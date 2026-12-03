import css from "./EuclidDeviceEditor.sass?inline"
import {
    Arrays, asInstanceOf, Color, int, isDefined, isRecord, Lifecycle, Maybe, Mulberry32, Notifier, Option, Optional, Procedure, Subscription, Terminator,
    UUID
} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {deferNextFrame, Events, Html, ShortcutManager} from "@opendaw/lib-dom"
import {EffectDeviceSchemaBox, Float32Field, Int32Field, SchemaBox} from "@opendaw/lib-box"
import {MidiKeys} from "@opendaw/lib-dsp"
import {
    AudioBusBoxAdapter, AutomatableParameterFieldAdapter, DeviceHost, PluginMidiEffectAdapter, SchemaParameters, TrackType
} from "@opendaw/studio-adapters"
import {NoteRegionBox} from "@opendaw/studio-boxes"
import {CanvasPainter, ClipboardEntry, ClipboardManager, ContextMenu, MenuItem} from "@opendaw/studio-core"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {DeviceEditor} from "@/ui/devices/DeviceEditor.tsx"
import {MenuItems} from "@/ui/devices/menu-items.ts"
import {DeviceMidiMeter} from "@/ui/devices/panel/DeviceMidiMeter.tsx"
import {StudioService} from "@/service/StudioService"
import {AutomationControl} from "@/ui/components/AutomationControl"
import {RelativeUnitValueDragging} from "@/ui/wrapper/RelativeUnitValueDragging"
import {ParameterLabel} from "@/ui/components/ParameterLabel"
import {MenuButton} from "@/ui/components/MenuButton"
import {GrooveMenus} from "@/ui/grooves/GrooveMenus"
import {SamplerValueLabel} from "@/ui/devices/instruments/SamplerDeviceEditor/SamplerValueLabel"
import {EuclidRhythm} from "@/ui/devices/midi-effects/Euclid/EuclidRhythm"
import {EuclidCircle} from "@/ui/devices/midi-effects/Euclid/EuclidCircle"
import {EuclidNotes} from "@/ui/devices/midi-effects/Euclid/EuclidNotes"
import {PatternClipboard} from "@/ui/devices/PatternClipboard"
import {PatternSwitch} from "@/ui/devices/PatternSwitch"
import {PluginShortcuts} from "@/ui/devices/PluginShortcuts"
import {Euclid} from "@/ui/devices/midi-effects/Euclid/Euclid"

const className = Html.adoptStyleSheet(css, "EuclidDeviceEditor")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    adapter: PluginMidiEffectAdapter
    deviceHost: DeviceHost
}

const PatternEntry = "euclid-pattern"
type CopiedPattern = { readonly rhythms: ReadonlyArray<ReadonlyArray<number>>, readonly groove: Maybe<UUID.String> }
const RhythmKeys = ["steps", "pulses", "rotate", "rate", "accents", "accentRotate", "bursts", "burstRotate", "repeats", "fade"] as const
const FlagKeys = ["mute", "solo"] as const
const RhythmTemplate: ReadonlyArray<number> = [...RhythmKeys, ...FlagKeys].map(() => 0)
const PatternFormat: PatternClipboard.Format<CopiedPattern> = {
    type: PatternEntry,
    valid: (value: unknown): value is CopiedPattern => isRecord(value)
        && PatternClipboard.isGroove(value.groove) && Array.isArray(value.rhythms)
        && value.rhythms.every((row: unknown) => PatternClipboard.sameShape(RhythmTemplate, row))
}
const LaneFormat: PatternClipboard.Format<ReadonlyArray<number>> = {
    type: "euclid-lane",
    valid: (value: unknown): value is ReadonlyArray<number> => PatternClipboard.sameShape(RhythmKeys.map(() => 0), value)
}
type Tracked = {
    readonly lane: SchemaBox
    readonly dot: HTMLElement
    readonly steps: ReadonlyArray<EuclidRhythm.Step>
    readonly duration: number
    readonly audible: boolean
}

export const EuclidDeviceEditor = ({lifecycle, service, adapter, deviceHost}: Construct) => {
    const {project} = service
    const deleteLaneKey = PluginShortcuts.of("EuclidDeviceBox").unwrap("Euclid's shortcuts")["delete-lane"]
    const {editing, midiLearning, liveStreamReceiver, engine, boxGraph} = project
    const box = asInstanceOf(adapter.box, EffectDeviceSchemaBox)
    const device = Euclid.deviceOf(box)
    const namedParameter = {
        pattern: SchemaParameters.knob(adapter.parameters, "pattern"),
        length: SchemaParameters.knob(adapter.parameters, "length"),
        rate: SchemaParameters.knob(adapter.parameters, "rate")
    }
    const changed = lifecycle.own(new Notifier<void>())
    const observe = (observer: Procedure<void>): Subscription => changed.subscribe(observer)
    const schedule = lifecycle.own(deferNextFrame(() => changed.notify()))
    lifecycle.own(boxGraph.subscribeToAllUpdates({onUpdate: () => schedule.request()}))
    let selected: int = 0
    let edited: int = Math.max(0, device.pattern.getValue())
    lifecycle.own(device.pattern.subscribe(owner => {
        if (owner.getValue() >= 0) {edited = owner.getValue()}
        schedule.request()
    }))
    const lanes = (): ReadonlyArray<SchemaBox> => Euclid.lanesOf(box)
    const lane = (): Option<SchemaBox> => {
        const all = lanes()
        return Option.wrap(all[Math.min(selected, all.length - 1)])
    }
    const rhythm = (): Option<Euclid.Rhythm> => lane().map(each => Euclid.rhythmOf(each, edited))
    const reported = {active: device.pattern.getValue(), waiting: Euclid.NoPattern, fresh: false}
    const reporting = (): boolean => engine.isPlaying.getValue() && reported.fresh
    const playingPattern = (): int => reporting() ? reported.active : device.pattern.getValue()
    const noteName = (note: int): Option<string> => deviceHost.audioUnitBoxAdapter().inputAdapter.flatMap(input =>
        input instanceof AudioBusBoxAdapter || !isDefined(input.noteName) ? Option.None : input.noteName(note))
    const labelOf = (note: int): string => noteName(note).unwrapOrElse(() => MidiKeys.toFullString(note))
    const area = (column: int, row: int): string => `${row * 2 + 2} / ${column} / ${row * 2 + 4} / ${column + 1}`
    const head = (title: string, color: Color, column: int, span: int): Array<HTMLElement> => [
        <section style={{gridArea: `1 / ${column} / -1 / ${column + span}`, "--color": color.toString()}}/>,
        <h3 className="head" style={{gridArea: `1 / ${column} / 2 / ${column + span}`, "--color": color.toString()}}>
            {title}
        </h3>
    ]
    const control = (caption: string, child: HTMLElement, gridArea: string): HTMLElement => (
        <div className="control" style={{gridArea}}>
            <h3>{caption}</h3>
            {child}
        </div>
    )
    const parameter = (caption: string, field: AutomatableParameterFieldAdapter<number>, gridArea: string): HTMLElement =>
        control(caption, (
            <AutomationControl lifecycle={lifecycle} editing={editing} midiLearning={midiLearning}
                               tracks={deviceHost.audioUnitBoxAdapter().tracks} parameter={field}>
                <RelativeUnitValueDragging lifecycle={lifecycle} editing={editing} parameter={field} supressValueFlyout={true}>
                    <ParameterLabel lifecycle={lifecycle} parameter={field} classList={["center"]} framed={true}/>
                </RelativeUnitValueDragging>
            </AutomationControl>
        ), gridArea)
    const {numberIn} = SamplerValueLabel
    const value = (min: number, max: number, step: number, print: (value: number) => SamplerValueLabel.Printed,
                   get: () => number, set: (value: number) => void, parse = numberIn): HTMLElement =>
        SamplerValueLabel.create(lifecycle, editing, observe, {
            name: "", min, max, step, print, parse, get, set, available: () => lane().nonEmpty()
        })
    const integer = (print: (value: number) => string = String) => (value: number): SamplerValueLabel.Printed =>
        [print(Math.round(value)), ""]
    const percent = (value: number): SamplerValueLabel.Printed => [String(Math.round(value * 100)), "%"]
    const fromPercent = (text: string): Optional<number> => {
        const parsed = numberIn(text)
        return isDefined(parsed) ? parsed / 100 : undefined
    }
    const rhythmValue = (pick: (rhythm: Euclid.Rhythm) => Int32Field, min: int, max: int): HTMLElement =>
        value(min, max, 1, integer(), () => rhythm().mapOr(each => pick(each).getValue(), 0),
            next => rhythm().ifSome(each => pick(each).setValue(Math.round(next))))
    const laneValue = (pick: (lane: SchemaBox) => Float32Field, min: number): HTMLElement =>
        value(min, 1, 0.01, percent, () => lane().mapOr(each => pick(each).getValue(), 0),
            next => lane().ifSome(each => pick(each).setValue(next)), fromPercent)
    const choice = (names: ReadonlyArray<string>, field: () => Option<Int32Field>): HTMLElement =>
        SamplerValueLabel.choice(lifecycle, observe, {
            names, get: () => field().mapOr(each => each.getValue(), 0),
            set: index => editing.modify(() => field().ifSome(each => each.setValue(index))),
            available: () => lane().nonEmpty()
        })
    const noteMenu = (): HTMLElement => {
        const label: HTMLElement = <label className="value"/>
        lifecycle.own(observe(() => label.textContent = lane().mapOr(each => labelOf(Euclid.laneOf(each).note.getValue()), "–")))
        const noteItem = (note: int): MenuItem => MenuItem.default({
            label: noteName(note).mapOr(name => `${MidiKeys.toFullString(note)}  ${name}`, MidiKeys.toFullString(note)),
            checked: lane().mapOr(each => Euclid.laneOf(each).note.getValue() === note, false)
        }).setTriggerProcedure(() => editing.modify(() => lane().ifSome(each => Euclid.laneOf(each).note.setValue(note))))
        const octaveItem = (octave: int): MenuItem => MenuItem.default({
            label: `${MidiKeys.toFullString(octave * 12)} to ${MidiKeys.toFullString(Math.min(127, octave * 12 + 11))}`,
            checked: lane().mapOr(each => Math.floor(Euclid.laneOf(each).note.getValue() / 12) === octave, false)
        }).setRuntimeChildrenProcedure(sub => Arrays.create(index => octave * 12 + index, 12)
            .filter(note => note < 128)
            .forEach(note => sub.addMenuItem(noteItem(note))))
        const root = MenuItem.root().setRuntimeChildrenProcedure(parent =>
            Arrays.create(octave => octave, 11).forEach(octave => parent.addMenuItem(octaveItem(octave))))
        return <MenuButton root={root} appearance={{color: Colors.gray, activeColor: Colors.bright}}>{label}</MenuButton>
    }
    const factor = (): number => Euclid.GlobalFactors[namedParameter.rate.getValue()] ?? 1
    const stepDuration = (rhythm: Euclid.Rhythm): number => (Euclid.ValueQuarters[rhythm.rate.getValue()] ?? 0.25) * 960 / factor()
    const stepOf = ({steps, duration}: Tracked): int => {
        if (!engine.isPlaying.getValue() || playingPattern() < 0 || steps.length === 0) {return -1}
        const length = namedParameter.length.getValue()
        const position = Math.max(0, engine.position.getValue())
        const local = length > 0 ? position % (length * 240 / factor()) : position
        return Math.floor(local / duration) % steps.length
    }
    const stepsOf = (each: SchemaBox, pattern: int): ReadonlyArray<EuclidRhythm.Step> => {
        const rhythm = Euclid.rhythmOf(each, pattern)
        return EuclidRhythm.steps({
            steps: rhythm.steps.getValue(), pulses: rhythm.pulses.getValue(), rotate: rhythm.rotate.getValue(),
            accents: rhythm.accents.getValue(), accentRotate: rhythm.accentRotate.getValue(),
            bursts: rhythm.bursts.getValue(), burstRotate: rhythm.burstRotate.getValue()
        })
    }
    const audibleIn = (all: ReadonlyArray<SchemaBox>, pattern: int) => {
        const soloed = all.some(other => Euclid.rhythmOf(other, pattern).solo.getValue())
        return (each: SchemaBox): boolean => {
            const {mute, solo} = Euclid.rhythmOf(each, pattern)
            return !mute.getValue() && (solo.getValue() || !soloed)
        }
    }
    const sounding = (tracked: Tracked): boolean => {
        const step = stepOf(tracked)
        if (step < 0 || !tracked.audible) {return false}
        return Euclid.laneOf(tracked.lane).gate.getValue() === 0 ? tracked.steps[step]?.hit === true : tracked.steps.some(entry => entry.hit)
    }
    const list: HTMLElement = <div className="lanes"/>
    const rows = lifecycle.own(new Terminator())
    let rowElements: ReadonlyArray<HTMLElement> = []
    let reveal = false
    let rowDots: ReadonlyArray<HTMLElement> = []
    let rendering: string = ""
    let tracked: ReadonlyArray<Tracked> = []
    let dragging: Option<int> = Option.None
    let moved: boolean = false
    const track = (): void => {
        const all = lanes()
        const pattern = Math.max(0, playingPattern())
        const audible = audibleIn(all, pattern)
        tracked = all.map((each, index) => ({
            lane: each, dot: rowDots[index], steps: stepsOf(each, pattern),
            duration: stepDuration(Euclid.rhythmOf(each, pattern)), audible: audible(each)
        })).filter(entry => isDefined(entry.dot))
    }
    const renderList = (): void => {
        const all = lanes()
        const audible = audibleIn(all, edited)
        const signature = all.map(each => [UUID.toString(each.address.uuid), Euclid.laneOf(each).note.getValue(),
            noteName(Euclid.laneOf(each).note.getValue()).unwrapOrElse(""), Euclid.rhythmOf(each, edited).mute.getValue(),
            Euclid.rhythmOf(each, edited).solo.getValue(), audible(each)
        ].join(":")).join("|") + `#${edited}`
        const current = Math.min(selected, all.length - 1)
        if (signature === rendering) {
            rowElements.forEach((row, index) => row.classList.toggle("selected", index === current))
            return
        }
        rendering = signature
        rows.terminate()
        const rendered = all.map((each, index) => {
            const toggle = (label: string, active: boolean, flip: () => void): HTMLElement => {
                const element: HTMLElement = <span className={Html.buildClassList("toggle", label === "S" && "solo", active && "active")}>
                    {label}
                </span>
                rows.ownAll(
                    Events.subscribe(element, "pointerdown", (event: PointerEvent) => {
                        if (!Events.isPrimaryButton(event)) {return}
                        event.stopPropagation()
                        editing.modify(flip)
                    }),
                    ContextMenu.subscribe(element, collector => collector.stopPropagation()))
                return element
            }
            const dot: HTMLElement = <span className="dot"/>
            const note = Euclid.laneOf(each).note.getValue()
            const {mute, solo} = Euclid.rhythmOf(each, edited)
            const row: HTMLElement = (
                <div className={Html.buildClassList("lane", !audible(each) && "silent")} tabIndex={-1}>
                    <span className="note">{MidiKeys.toFullString(note)}</span>
                    {dot}
                    <span className="name">{noteName(note).unwrapOrElse("")}</span>
                    {toggle("M", mute.getValue(), () => mute.setValue(!mute.getValue()))}
                    {toggle("S", solo.getValue(), () => solo.setValue(!solo.getValue()))}
                </div>
            )
            rows.ownAll(
                Events.subscribe(row, "pointerdown", (event: PointerEvent) => {
                    selected = index
                    row.focus()
                    if (Events.isPrimaryButton(event)) {
                        dragging = Option.wrap(index)
                        list.setPointerCapture(event.pointerId)
                    }
                    changed.notify()
                }),
                ContextMenu.subscribe(row, collector => collector.addItems(
                    MenuItem.default({label: "Copy lane"}).setTriggerProcedure(() => ClipboardManager.write(copyLane(each))),
                    MenuItem.default({label: "Paste lane", selectable: PatternClipboard.pastable(LaneFormat)})
                        .setTriggerProcedure(() => PatternClipboard.pasteFromMenu(LaneFormat, each, values => applyLane(each, values))),
                    MenuItem.default({
                        label: "Delete lane", separatorBefore: true,
                        shortcut: deleteLaneKey.shortcut.format()
                    }).setTriggerProcedure(() => deleteLane(each))))
            )
            return [row, dot] as const
        })
        rowElements = rendered.map(([row]) => row)
        rowDots = rendered.map(([, dot]) => dot)
        rowElements.forEach((row, index) => row.classList.toggle("selected", index === current))
        list.replaceChildren(...rowElements)
        if (reveal) {
            reveal = false
            rowElements[current]?.scrollIntoView({block: "nearest"})
        }
    }
    const endDrag = (): void => {
        dragging = Option.None
        if (moved) {editing.mark()}
        moved = false
    }
    lifecycle.ownAll(
        Events.subscribe(list, "pointermove", (event: PointerEvent) => dragging.ifSome(from => {
            const above = rowElements.filter(row => row.getBoundingClientRect().top <= event.clientY).length
            const to = Math.max(0, Math.min(lanes().length - 1, above - 1))
            if (to === from) {return}
            editing.modify(() => Euclid.moveLane(box, from, to), false)
            moved = true
            selected = to
            dragging = Option.wrap(to)
        })),
        Events.subscribe(list, "pointerup", endDrag),
        Events.subscribe(list, "pointercancel", endDrag),
        {terminate: endDrag}
    )
    const roll = (all: boolean): void => {editing.modify(() => {
        const seed = device.seed.getValue()
        device.seed.setValue(seed + 1)
        const random = new Mulberry32(seed)
        const targets = all ? lanes() : lane().mapOr(each => [each], [])
        targets.forEach(each => {
            const {steps, pulses, rotate, accents, accentRotate} = Euclid.rhythmOf(each, edited)
            const length = random.nextElement([8, 12, 16, 16, 16, 24, 32])
            const hits = random.nextInt(1, Math.ceil(length * 0.75) + 1)
            steps.setValue(length)
            pulses.setValue(hits)
            rotate.setValue(random.nextInt(0, length))
            accents.setValue(random.nextInt(0, hits + 1))
            accentRotate.setValue(random.nextInt(0, hits))
        })
    })}
    const button = (label: string, action: () => void): HTMLElement => {
        const element: HTMLElement = <div className="button">{label}</div>
        lifecycle.own(Events.subscribe(element, "click", action))
        return element
    }
    const addLane = (): void => {editing.modify(() => {
        if (lanes().length >= Euclid.MaxLanes) {return}
        const used = new Set(lanes().map(each => Euclid.laneOf(each).note.getValue()))
        const start = lane().mapOr(each => Euclid.laneOf(each).note.getValue(), 60)
        const note = Arrays.create(index => (start + index) % 128, 128).find(candidate => !used.has(candidate)) ?? start
        Euclid.createLane(boxGraph, box, note)
        selected = lanes().length - 1
        reveal = true
    })}
    const deleteLane = (lane: SchemaBox): void => {
        const index = lanes().indexOf(lane)
        if (index < 0) {return}
        const focused = rowElements.some(row => row === document.activeElement)
        editing.modify(() => Euclid.removeLane(box, lane))
        selected = Math.max(0, Math.min(index, lanes().length - 1))
        changed.notify()
        if (focused) {rowElements[selected]?.focus()}
    }
    const copyLane = (lane: SchemaBox): ClipboardEntry => {
        const rhythm = Euclid.rhythmOf(lane, edited)
        return PatternClipboard.encode(LaneFormat, RhythmKeys.map(key => rhythm[key].getValue()))
    }
    const applyLane = (lane: SchemaBox, values: ReadonlyArray<number>): void => {
        editing.mark()
        editing.modify(() => {
            const rhythm = Euclid.rhythmOf(lane, edited)
            RhythmKeys.forEach((key, at) => rhythm[key].setValue(values[at]))
        })
    }
    const focusedLane = (): Option<SchemaBox> => {
        const index = rowElements.findIndex(row => row === document.activeElement)
        return index >= 0 ? Option.wrap(lanes()[index]) : Option.None
    }
    lifecycle.own(ClipboardManager.install(list, {
        canCopy: () => focusedLane().nonEmpty(),
        canCut: () => false,
        canPaste: (entry: ClipboardEntry) => focusedLane().nonEmpty() && PatternClipboard.decode(LaneFormat, entry).nonEmpty(),
        copy: () => focusedLane().map(copyLane),
        cut: () => Option.None,
        paste: (entry: ClipboardEntry) => focusedLane()
            .ifSome(each => PatternClipboard.decode(LaneFormat, entry).ifSome(values => applyLane(each, values)))
    }))
    const shortcuts = lifecycle.own(ShortcutManager.get().createContext(list, "Euclid Lanes", 1))
    lifecycle.own(shortcuts.register(deleteLaneKey.shortcut,
        () => focusedLane().mapOr(each => {
            deleteLane(each)
            return true
        }, false)))
    const copyPattern = (pattern: int): ClipboardEntry => PatternClipboard.encode(PatternFormat, {
        rhythms: lanes().map(each => {
            const rhythm = Euclid.rhythmOf(each, pattern)
            return [...RhythmKeys.map(key => rhythm[key].getValue()), ...FlagKeys.map(key => rhythm[key].getValue() ? 1 : 0)]
        }),
        groove: PatternClipboard.grooveOf(device.grooves[pattern])
    })
    const pastePattern = (pattern: int, entry: ClipboardEntry): void =>
        PatternClipboard.decode(PatternFormat, entry).ifSome(copied => applyPattern(pattern, copied))
    const applyPattern = (pattern: int, copied: CopiedPattern): void => {
        editing.mark()
        editing.modify(() => {
            lanes().forEach((each, index) => {
                const values = copied.rhythms[index]
                if (!isDefined(values)) {return}
                const rhythm = Euclid.rhythmOf(each, pattern)
                RhythmKeys.forEach((key, at) => rhythm[key].setValue(values[at]))
                FlagKeys.forEach((key, at) => rhythm[key].setValue(values[RhythmKeys.length + at] !== 0))
            })
            PatternClipboard.referGroove(device.grooves[pattern], copied.groove)
        })
    }
    const exportPattern = (pattern: int): void => {
        const {api} = project
        const track = deviceHost.audioUnitBoxAdapter().tracks.collection.adapters().find(each => each.type === TrackType.Notes)
        if (!isDefined(track)) {return}
        const length = namedParameter.length.getValue()
        const period = length > 0 ? length * 240 / factor() : Infinity
        const duration = length > 0 ? period : 3840
        const all = lanes()
        const audible = audibleIn(all, pattern)
        const notes = EuclidNotes.of(all.map(each => {
            const rhythm = Euclid.rhythmOf(each, pattern)
            return {
                note: Euclid.laneOf(each).note.getValue(), velocity: Euclid.laneOf(each).velocity.getValue(), gate: Euclid.laneOf(each).gate.getValue(), audible: audible(each),
                steps: stepsOf(each, pattern), step: stepDuration(rhythm), repeats: rhythm.repeats.getValue(), fade: rhythm.fade.getValue()
            }
        }), duration, period)
        editing.modify(() => api.createTrackRegion(track.box, Math.max(0, service.timeline.snapping.floor(engine.position.getValue())),
            duration, {name: `Euclid ${pattern + 1}`}).ifSome(region => notes.forEach(({position, duration, pitch, velocity}) =>
            api.createNoteEvent({owner: asInstanceOf(region, NoteRegionBox), position, duration, pitch, velocity}))))
    }
    const tiles: HTMLElement = <div className="tiles" style={{gridArea: "2 / 1 / 6 / 3"}}/>
    const tileElements = Arrays.create(index => {
        const off = index === Euclid.Patterns
        const pattern = off ? Euclid.Off : index
        const tile: HTMLElement = <div className={Html.buildClassList("tile", off && "off")} tabIndex={-1}>
            {off ? "Off" : String(index + 1)}
        </div>
        lifecycle.ownAll(
            Events.subscribe(tile, "pointerdown", () => tile.focus()),
            Events.subscribe(tile, "click", () => {
                if (!off) {edited = index}
                editing.modify(() => namedParameter.pattern.setValueAt(pattern, PatternSwitch.at(project)))
            }),
            ContextMenu.subscribe(tile, collector => {
                if (off) {return}
                collector.addItems(
                    MenuItem.default({label: "Copy pattern"}).setTriggerProcedure(() => ClipboardManager.write(copyPattern(index))),
                    MenuItem.default({label: "Paste pattern",
                        selectable: PatternClipboard.pastable(PatternFormat)})
                        .setTriggerProcedure(() => PatternClipboard.pasteFromMenu(PatternFormat, box, copied => applyPattern(index, copied))),
                    MenuItem.default({label: "Export to Note Region", separatorBefore: true})
                        .setTriggerProcedure(() => exportPattern(index)))
            })
        )
        return tile
    }, Euclid.Patterns + 1)
    tiles.append(...tileElements)
    PatternClipboard.install(lifecycle, tiles, PatternFormat, tileElements.slice(0, Euclid.Patterns), copyPattern, pastePattern)
    lifecycle.ownAll(
        liveStreamReceiver.subscribeIntegers(box.address.append(Euclid.StateKey), ([active, waiting]) => {
            if (reported.fresh && reported.active === active && reported.waiting === waiting) {return}
            reported.active = active
            reported.waiting = waiting
            reported.fresh = true
            changed.notify()
        }),
        engine.isPlaying.subscribe(() => {
            reported.fresh = false
            changed.notify()
        })
    )
    const updateTiles = (): void => {
        const active = playingPattern()
        const waiting = reporting() ? reported.waiting : Euclid.NoPattern
        tileElements.forEach((tile, index) => {
            const pattern = index === Euclid.Patterns ? Euclid.Off : index
            tile.classList.toggle("active", active === pattern)
            tile.classList.toggle("fired", waiting === pattern)
            tile.classList.toggle("edited", pattern === edited && active !== pattern)
        })
    }
    const grooveLabel: HTMLElement = <label className="value"/>
    const grooveButton: HTMLElement = (
        <MenuButton root={MenuItem.root().setRuntimeChildrenProcedure(parent =>
            GrooveMenus.choiceItems(project, [device.grooves[edited]])(parent))}
                    appearance={{color: Colors.gray, activeColor: Colors.bright}}>{grooveLabel}</MenuButton>
    )
    const canvas: HTMLCanvasElement = <canvas/>
    let playing: int = -1
    const painter = lifecycle.own(new CanvasPainter(canvas, ({context, actualWidth, actualHeight}) => {
        context.clearRect(0, 0, actualWidth, actualHeight)
        lane().ifSome(each => {
            const rhythm = Euclid.rhythmOf(each, edited)
            EuclidCircle.paint(context, actualWidth, actualHeight, {
                steps: stepsOf(each, edited), repeats: rhythm.repeats.getValue(), fade: rhythm.fade.getValue(), playing,
                caption: `${rhythm.pulses.getValue()}/${rhythm.steps.getValue()}`, rate: Euclid.Values[rhythm.rate.getValue()] ?? ""
            })
        })
    }))
    const updatePlayhead = (): void => {
        const shown = lane().flatMap(each => Option.wrap(tracked.find(entry => entry.lane === each)))
        const step = edited === playingPattern() ? shown.mapOr(stepOf, -1) : -1
        if (step !== playing) {
            playing = step
            painter.requestUpdate()
        }
        tracked.forEach(entry => entry.dot.classList.toggle("on", sounding(entry)))
    }
    lifecycle.own(engine.position.subscribe(updatePlayhead))
    lifecycle.own(observe(() => {
        renderList()
        track()
        updatePlayhead()
        updateTiles()
        grooveLabel.textContent = GrooveMenus.tooltip(project, device.grooves[edited])().replace("Groove: ", "")
        painter.requestUpdate()
    }))
    const {green, blue, purple, red, orange, yellow} = Colors
    const controls: HTMLElement = (
        <div className={className}>
            {head("PATTERN", green, 1, 2)}
            {tiles}
            {parameter("Length", namedParameter.length, "6 / 1 / 8 / 2")}
            {parameter("Rate", namedParameter.rate, "6 / 2 / 8 / 3")}
            {control("Groove", grooveButton, "8 / 1 / 10 / 3")}
            <header style={{gridArea: "1 / 3 / -1 / 4"}}>{canvas}</header>
            {head("LANES", blue, 4, 3)}
            <div className="lanes-area" style={{gridArea: "2 / 4 / 10 / 7"}}>
                {list}
                <div className="buttons">
                    {button("+ Lane", addLane)}
                    {button("Roll Lane", () => roll(false))}
                    {button("Roll All", () => roll(true))}
                </div>
            </div>
            {head("NOTE", purple, 7, 1)}
            {control("Note", noteMenu(), area(7, 0))}
            {control("Gate", choice(Euclid.Gates, () => lane().map(each => Euclid.laneOf(each).gate)), area(7, 1))}
            {control("Chance", laneValue(each => Euclid.laneOf(each).chance, 0), area(7, 2))}
            {head("PULSES", red, 8, 1)}
            {control("Steps", rhythmValue(each => each.steps, 1, Euclid.MaxSteps), area(8, 0))}
            {control("Pulses", rhythmValue(each => each.pulses, 0, Euclid.MaxSteps), area(8, 1))}
            {control("Rotate", rhythmValue(each => each.rotate, 0, Euclid.MaxSteps - 1), area(8, 2))}
            {control("Rate", choice(Euclid.Values, () => rhythm().map(each => each.rate)), area(8, 3))}
            {head("ACCENT", orange, 9, 1)}
            {control("Steps", rhythmValue(each => each.accents, 0, Euclid.MaxSteps), area(9, 0))}
            {control("Rotate", rhythmValue(each => each.accentRotate, 0, Euclid.MaxSteps - 1), area(9, 1))}
            {control("Velocity", laneValue(each => Euclid.laneOf(each).velocity, 0), area(9, 2))}
            {head("BURST", yellow, 10, 1)}
            {control("Bursts", rhythmValue(each => each.bursts, 0, Euclid.MaxSteps), area(10, 0))}
            {control("Rotate", rhythmValue(each => each.burstRotate, 0, Euclid.MaxSteps - 1), area(10, 1))}
            {control("Repeats", rhythmValue(each => each.repeats, Euclid.MinRepeats, Euclid.MaxRepeats), area(10, 2))}
            {control("Fade", value(-1, 1, 0.02, percent, () => rhythm().mapOr(each => each.fade.getValue(), 0),
                next => rhythm().ifSome(each => each.fade.setValue(next)), fromPercent), area(10, 3))}
        </div>
    )
    changed.notify()
    return (
        <DeviceEditor lifecycle={lifecycle}
                      service={service}
                      adapter={adapter}
                      populateMenu={parent => MenuItems.forEffectDevice(parent, service, deviceHost, adapter)}
                      populateControls={() => controls}
                      populateMeter={() => (
                          <DeviceMidiMeter lifecycle={lifecycle} receiver={liveStreamReceiver} address={adapter.address}/>
                      )}
                      icon={IconSymbol.Random}/>
    )
}
