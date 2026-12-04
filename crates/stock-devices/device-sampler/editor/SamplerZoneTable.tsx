import {
    Arrays, clamp, EmptyExec, Exec, Func, int, isDefined, Option, Optional, Procedure, Provider, Subscription
} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events} from "@opendaw/lib-dom"
import {MidiKeys} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {SamplerBoxes} from "./SamplerBoxes"
import {SamplerValueLabel} from "./SamplerValueLabel"
import {SamplerZoneMap} from "./SamplerZoneMap"

export namespace SamplerZoneTable {
    type Zone = SamplerBoxes.Zone
    type NumberField = PluginEditorContext.Value<number>
    type BooleanField = PluginEditorContext.Value<boolean>
    export type Frames = { readonly numFrames: int, readonly sampleRate: number }
    export type Table = { readonly element: HTMLElement, readonly zoneAt: Func<EventTarget, Option<Zone>> }
    export interface Model {
        readonly rows: Provider<ReadonlyArray<Zone>>
        readonly selection: Provider<ReadonlyArray<Zone>>
        readonly focused: Provider<Optional<Zone>>
        select(zones: ReadonlyArray<Zone>, focus: Zone): void
        readonly toggle: Procedure<Zone>
        readonly remove: Procedure<Zone>
        readonly framesOf: Func<Zone, Optional<Frames>>
        readonly nameOf: Func<Zone, string>
        readonly uuidOf: Func<Zone, string>
    }
    interface Column {
        readonly title: string
        readonly group: string
        readonly kind: "value" | "toggle" | "choice"
        readonly min: number
        readonly max: number
        readonly step: number
        readonly get: Func<Zone, number>
        set(zone: Zone, value: number): void
        print(value: number, zone: Zone): SamplerValueLabel.Printed
        parse(text: string, zone: Zone): Option<number>
        // changes the row it is edited in only, whatever is selected
        readonly single?: boolean
        readonly disabled?: Func<Zone, boolean>
    }
    type Cell = { readonly zone: Zone, readonly column: Column, readonly element: HTMLElement }
    type Row = {
        readonly zone: Zone, readonly element: HTMLElement
        readonly values: ReadonlyArray<HTMLElement>
    }

    const MaxKey = SamplerZoneMap.NumKeys - 1
    const MaxFrame: int = 0x7FFFFFFF
    const RowHeight = 16
    const Overscan = 4
    const LoopNames: ReadonlyArray<string> = ["Off", "Gate", "Always"]
    const NoteOffsets: Readonly<Record<string, int>> = {c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11}
    const numberIn = (text: string): Option<number> => Option.wrap(SamplerValueLabel.numberIn(text))

    const parseKey = (text: string): Option<number> => {
        const note = /^\s*([a-g])(#?)(-?\d)\s*$/i.exec(text)
        return isDefined(note)
            ? Option.wrap(NoteOffsets[note[1].toLowerCase()] + (note[2] === "#" ? 1 : 0) + (parseInt(note[3]) + 2) * 12)
            : numberIn(text)
    }
    const printSeconds = (seconds: number): SamplerValueLabel.Printed =>
        seconds < 1.0 ? [String(Math.round(seconds * 1000)), "ms"] : [seconds.toFixed(2), "s"]
    const parseSeconds = (text: string): Option<number> =>
        numberIn(text).map(value => /ms/i.test(text) || (!/s/i.test(text) && value >= 10) ? value / 1000 : value)
    const scaled = (factor: number): Func<string, Option<number>> => text => numberIn(text).map(value => value / factor)

    const columns = (framesOf: Func<Zone, Optional<Frames>>): ReadonlyArray<Column> => {
        const key = (title: string, field: Func<Zone, NumberField>): Column => ({
            title, group: "Key", kind: "value", min: 0, max: MaxKey, step: 1,
            get: zone => field(zone).getValue(), set: (zone, value) => field(zone).setValue(Math.round(value)),
            print: value => [MidiKeys.toFullString(Math.round(value)), ""], parse: parseKey
        })
        const whole = (title: string, group: string, min: int, max: int, unit: string,
                       field: Func<Zone, NumberField>): Column => ({
            title, group, kind: "value", min, max, step: 1,
            get: zone => field(zone).getValue(), set: (zone, value) => field(zone).setValue(Math.round(value)),
            print: value => [String(Math.round(value)), unit], parse: text => numberIn(text)
        })
        const toggle = (title: string, group: string, field: Func<Zone, BooleanField>): Column => ({
            title, group, kind: "toggle", min: 0, max: 1, step: 1,
            get: zone => field(zone).getValue() ? 1 : 0, set: (zone, value) => field(zone).setValue(value >= 0.5),
            print: value => [value >= 0.5 ? "On" : "Off", ""], parse: text => Option.wrap(/on|1|yes/i.test(text) ? 1 : 0)
        })
        // positions are edited in seconds and stored in frames, the end of the sample when they reach it
        const position = (title: string, field: Func<Zone, NumberField>, open: boolean, other: Func<Zone, NumberField>): Column => {
            const lengthOf = (zone: Zone): number => {
                const frames = framesOf(zone)
                return isDefined(frames) && frames.sampleRate > 0 ? frames.numFrames / frames.sampleRate : 0.0
            }
            return {
                title, group: "Waveform", kind: "value", min: 0.0, max: 3600.0, step: 0.005,
                disabled: zone => lengthOf(zone) === 0.0,
                get: zone => {
                    const frames = framesOf(zone)
                    return isDefined(frames) && frames.sampleRate > 0 ? Math.min(field(zone).getValue(), frames.numFrames) / frames.sampleRate : 0.0
                },
                set: (zone, value) => {
                    const frames = framesOf(zone)
                    if (!isDefined(frames)) {return}
                    const limit = Math.min(other(zone).getValue(), frames.numFrames)
                    const wanted = Math.round(clamp(value, 0.0, lengthOf(zone)) * frames.sampleRate)
                    const frame = open ? Math.max(wanted, limit + 1) : Math.max(0, Math.min(wanted, limit - 1))
                    field(zone).setValue(open && frame >= frames.numFrames ? MaxFrame : frame)
                },
                print: printSeconds, parse: parseSeconds
            }
        }
        const low = (column: Column, limit: Func<Zone, number>): Column =>
            ({...column, set: (zone, value) => column.set(zone, Math.min(value, limit(zone)))})
        const high = (column: Column, limit: Func<Zone, number>): Column =>
            ({...column, set: (zone, value) => column.set(zone, Math.max(value, limit(zone)))})
        return [
            low(key("Low", zone => zone.keyLow), zone => zone.keyHigh.getValue()),
            high(key("High", zone => zone.keyHigh), zone => zone.keyLow.getValue()),
            whole("Fade", "Key", 0, 24, "", zone => zone.keyFade),
            low(whole("Low", "Velocity", 1, 127, "", zone => zone.velocityLow), zone => zone.velocityHigh.getValue()),
            high(whole("High", "Velocity", 1, 127, "", zone => zone.velocityHigh), zone => zone.velocityLow.getValue()),
            whole("Fade", "Velocity", 0, 64, "", zone => zone.velocityFade),
            {...key("Root", zone => zone.rootKey), group: "Pitch"},
            whole("Transp", "Pitch", -24, 24, "st", zone => zone.transpose),
            {
                title: "Tune", group: "Pitch", kind: "value", min: -100, max: 100, step: 1,
                get: zone => zone.tune.getValue(), set: (zone, value) => zone.tune.setValue(value),
                print: value => [String(Math.round(value)), "ct"], parse: text => numberIn(text)
            },
            {
                title: "Gain", group: "Playback", kind: "value", min: -72, max: 12, step: 0.1,
                get: zone => zone.gain.getValue(), set: (zone, value) => zone.gain.setValue(value),
                print: value => [value.toFixed(1), "dB"], parse: text => numberIn(text)
            },
            {
                title: "Pan", group: "Playback", kind: "value", min: -1, max: 1, step: 0.01,
                get: zone => zone.panning.getValue(), set: (zone, value) => zone.panning.setValue(value),
                print: value => Math.round(value * 100) === 0 ? ["C", ""] : [String(Math.abs(Math.round(value * 100))), value < 0 ? "L" : "R"],
                parse: text => /^\s*c\s*$/i.test(text) ? Option.wrap(0.0)
                    : numberIn(text).map(value => (/l/i.test(text) ? -Math.abs(value) : value) / 100)
            },
            {
                title: "Track", group: "Playback", kind: "value", min: 0, max: 1, step: 0.01,
                get: zone => zone.keyTrack.getValue(), set: (zone, value) => zone.keyTrack.setValue(value),
                print: value => [String(Math.round(value * 100)), "%"], parse: scaled(100)
            },
            {...whole("Turn", "Playback", 1, 128, "", zone => zone.sequence), single: true},
            toggle("Rev", "Playback", zone => zone.reverse),
            toggle("1 Shot", "Playback", zone => zone.oneShot),
            position("Start", zone => zone.sampleStart, false, zone => zone.sampleEnd),
            position("End", zone => zone.sampleEnd, true, zone => zone.sampleStart),
            {
                title: "Loop", group: "Waveform", kind: "choice", min: 0, max: 2, step: 1,
                disabled: zone => zone.oneShot.getValue(),
                get: zone => zone.loopMode.getValue(), set: (zone, value) => zone.loopMode.setValue(Math.round(value)),
                print: value => [LoopNames[Math.round(value)] ?? "", ""],
                parse: text => {
                    const index = LoopNames.findIndex(name => name.toLowerCase() === text.trim().toLowerCase())
                    return index >= 0 ? Option.wrap(index) : numberIn(text)
                }
            },
            {...toggle("Alt", "Waveform", zone => zone.loopAlternate), disabled: zone => zone.oneShot.getValue()},
            {
                title: "Fade", group: "Waveform", kind: "value", min: 0, max: 1, step: 0.005,
                disabled: zone => zone.loopAlternate.getValue(),
                get: zone => zone.loopFade.getValue(), set: (zone, value) => zone.loopFade.setValue(value),
                print: printSeconds, parse: parseSeconds
            },
            position("From", zone => zone.loopStart, false, zone => zone.loopEnd),
            position("To", zone => zone.loopEnd, true, zone => zone.loopStart)
        ]
    }

    export const create = (context: PluginEditorContext, observe: Func<Exec, Subscription>, model: Model): Table => {
        const {lifecycle, ui, edit} = context
        const factory = DefaultFactory.of(context)
        const all = columns(model.framesOf)
        const groups = all.filter((column, index) => index === 0 || all[index - 1].group !== column.group).map(({group}) => group)
        const body: HTMLElement = <div className="body"/>
        const before: HTMLElement = <div className="space before"/>
        const after: HTMLElement = <div className="space after"/>
        const hint: HTMLElement = <div className="hint">Click a zone on the map or a sample in the list. Its zones show here with all their values.</div>
        const cells = new WeakMap<Element, Cell>()
        const names = new WeakMap<Element, Zone>()
        const removes = new WeakMap<Element, Zone>()
        const state: {
            rows: ReadonlyArray<Row>, listed: ReadonlyArray<Zone>, signature: string
            pressed: Optional<Cell>, lastPressed: Optional<Cell>, repeated: boolean
        } = {rows: Arrays.empty(), listed: Arrays.empty(), signature: "", pressed: undefined, lastPressed: undefined, repeated: false}
        const targets = (zone: Zone): ReadonlyArray<Zone> => {
            const selection = model.selection()
            return selection.includes(zone) ? selection : [zone]
        }
        const apply = (zone: Zone, column: Column, value: number): void =>
            (column.single === true ? [zone] : targets(zone)).forEach(target => column.set(target, clamp(value, column.min, column.max)))
        const build = (zones: ReadonlyArray<Zone>): void => {
            state.rows = zones.map(zone => {
                const name: HTMLElement = <span className="name">{model.nameOf(zone)}</span>
                names.set(name, zone)
                const values: ReadonlyArray<HTMLElement> = all.map(column => {
                    const value: HTMLElement = (
                        <span className={`cell ${column.group.toLowerCase()} ${column.kind}`}>
                            {column.kind === "toggle" && factory.icon("Checkbox")}
                        </span>
                    )
                    cells.set(value, {zone, column, element: value})
                    return value
                })
                const remove: HTMLElement = <div className="remove">{factory.icon("Close")}</div>
                removes.set(remove, zone)
                Array.from(remove.querySelectorAll("*")).forEach(child => removes.set(child, zone))
                return {zone, values, element: <div className="row">{name}{values}{remove}</div>}
            })
            body.replaceChildren(before, ...state.rows.map(({element}) => element), after, hint)
        }
        const update = (): void => {
            const listed = model.rows()
            state.listed = listed
            const inView = Math.ceil(Math.max(body.clientHeight, RowHeight * 4) / RowHeight)
            const top = Math.max(0, Math.min(Math.floor(body.scrollTop / RowHeight), listed.length - inView))
            const first = Math.max(0, top - Overscan), last = Math.min(listed.length, top + inView + Overscan)
            const shown = listed.slice(first, last)
            const next = `${first}/${listed.length}/${shown.map(zone => `${model.uuidOf(zone)}/${model.nameOf(zone)}`).join("|")}`
            if (next !== state.signature) {
                state.signature = next
                before.style.height = `${first * RowHeight}px`
                after.style.height = `${(listed.length - last) * RowHeight}px`
                build(shown)
            }
            hint.classList.toggle("hidden", listed.length > 0)
            const selection = new Set(model.selection()), focused = model.focused()
            state.rows.forEach(({zone, element, values}) => {
                element.classList.toggle("selected", selection.has(zone))
                element.classList.toggle("active", zone === focused)
                element.classList.toggle("off", !zone.enabled.getValue())
                values.forEach((value, index) => {
                    const column = all[index]
                    const disabled = column.disabled?.(zone) === true
                    value.classList.toggle("disabled", disabled)
                    if (column.kind === "toggle") {
                        value.classList.toggle("on", column.get(zone) >= 0.5)
                        return
                    }
                    const [text, unit] = column.print(column.get(zone), zone)
                    if (value.textContent !== text) {value.textContent = text}
                    if ((value.getAttribute("unit") ?? "") === unit) {return}
                    if (unit.length > 0) {value.setAttribute("unit", unit)} else {value.removeAttribute("unit")}
                })
            })
        }
        const fade = (): void => {
            body.classList.toggle("more-above", body.scrollTop > 0)
            body.classList.toggle("more-below", body.scrollTop + body.clientHeight < body.scrollHeight - 1)
        }
        const drag = SamplerValueLabel.gesture(context)
        const cellOf = (event: Event): Option<Cell> => Option.wrap(event.target instanceof Element ? cells.get(event.target) : undefined)
        const end = (commit: boolean): void => {
            const cell = state.pressed
            state.pressed = undefined
            const clicked = drag.end(commit)
            if (clicked.isEmpty() || !isDefined(cell) || cell.column.kind === "value") {return}
            const {zone, column, element} = cell
            if (column.kind === "toggle") {
                edit(() => apply(zone, column, 1 - column.get(zone)))
                return
            }
            // a choice opens its values below the cell
            const current = Math.round(column.get(zone))
            ui.openMenu(element, Array.from({length: column.max - column.min + 1}, (_, offset) => column.min + offset).map(index => ({
                label: column.print(index, zone)[0], checked: index === current,
                action: () => edit(() => apply(zone, column, index))
            })))
        }
        lifecycle.ownAll(
            observe(() => {
                update()
                fade()
            }),
            Events.subscribe(body, "scroll", () => {
                update()
                fade()
            }),
            Events.subscribe(body, "pointerdown", (event: PointerEvent) => {
                if (!Events.isPrimaryButton(event) || !(event.target instanceof Element)) {return}
                const previous = state.lastPressed
                state.lastPressed = undefined
                const removed = removes.get(event.target)
                if (isDefined(removed)) {
                    model.remove(removed)
                    return
                }
                const named = names.get(event.target)
                if (isDefined(named)) {
                    const anchor = model.focused()
                    const zones = state.listed
                    const from = isDefined(anchor) ? zones.indexOf(anchor) : -1
                    if (event.shiftKey && from >= 0 && isDefined(anchor)) {
                        const to = zones.indexOf(named)
                        model.select(zones.slice(Math.min(from, to), Math.max(from, to) + 1), anchor)
                    } else if (event.metaKey || event.ctrlKey) {
                        model.toggle(named)
                    } else {
                        model.select([named], named)
                    }
                    return
                }
                const cell = cellOf(event).unwrapOrUndefined()
                if (!isDefined(cell)) {return}
                const {zone, column} = cell
                if (column.disabled?.(zone) === true) {return}
                body.setPointerCapture(event.pointerId)
                state.pressed = cell
                state.repeated = previous?.zone === zone && previous.column === column
                state.lastPressed = cell
                drag.begin({
                    element: cell.element, min: column.min, max: column.max,
                    step: column.kind === "value" ? column.step : 0,
                    get: () => column.get(zone), set: value => apply(zone, column, value)
                }, event)
            }),
            Events.subscribe(body, "pointermove", (event: PointerEvent) => {
                if (state.pressed?.column.kind === "value") {drag.move(event)}
            }),
            Events.subscribe(body, "pointerup", () => end(true)),
            Events.subscribe(body, "pointercancel", () => end(false)),
            Events.subscribe(body, "dblclick", (event: MouseEvent) => {
                // the pointer is captured by the body, so the cell is the one that was pressed last
                const cell = state.lastPressed
                if (!state.repeated || !isDefined(cell) || cell.column.kind !== "value") {return}
                end(false)
                const {zone, column, element} = cell
                const [text, unit] = column.print(column.get(zone), zone)
                const shown = unit.length > 0 ? `${text} ${unit}` : text
                ui.floatingInput(element, shown, {at: event}).then(typed => {
                    if (!zone.box.isAttached()) {return}
                    column.parse(typed, zone).ifSome(value => {
                        if (Number.isFinite(value)) {edit(() => apply(zone, column, value))}
                    })
                }, EmptyExec)
            })
        )
        build(Arrays.empty())
        update()
        const zoneAt = (target: EventTarget): Option<Zone> =>
            Option.wrap(state.rows.find(({element}) => target instanceof Node && element.contains(target))?.zone)
        const spanOf = (group: string): HTMLElement => {
            const element: HTMLElement = <span className={`group ${group.toLowerCase()}`}>{group}</span>
            element.style.setProperty("--span", String(all.filter(column => column.group === group).length))
            return element
        }
        const element: HTMLElement = (
            <div className="zone-table">
                <div className="head groups">
                    <span className="name"/>
                    {groups.map(spanOf)}
                    <span/>
                </div>
                <div className="head titles">
                    <span className="name">Sample</span>
                    {all.map(column => <span className={`cell ${column.group.toLowerCase()}`}>{column.title}</span>)}
                    <span/>
                </div>
                <div className="frame">{body}</div>
            </div>
        )
        return {element, zoneAt}
    }
}
