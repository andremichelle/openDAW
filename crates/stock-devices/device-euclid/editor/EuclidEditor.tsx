import css from "./EuclidEditor.sass?inline"
import {Arrays, Exec, int, isDefined, Mulberry32, Notifier, Option, Optional, Subscription, Terminator} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {deferNextFrame, Events, Html} from "@opendaw/lib-dom"
import {MidiKeys} from "@opendaw/lib-dsp"

import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {Euclid} from "./Euclid"
import {EuclidClipboard} from "./EuclidClipboard"
import {EuclidRhythm} from "./EuclidRhythm"
import {EuclidCircle} from "./EuclidCircle"
import {EuclidNotes} from "./EuclidNotes"

const className = Html.adoptStyleSheet(css, "EuclidEditor")

type NumberField = PluginEditorContext.Value<number>
type BooleanField = PluginEditorContext.Value<boolean>
type Lane = { readonly note: NumberField, readonly velocity: NumberField, readonly chance: NumberField, readonly gate: NumberField }
type Rhythm = Readonly<Record<typeof Euclid.RhythmKeys[number], NumberField>>
    & Readonly<Record<typeof Euclid.FlagKeys[number], BooleanField>>
type Tracked = {
    readonly lane: PluginEditorContext.Box
    readonly dot: HTMLElement
    readonly steps: ReadonlyArray<EuclidRhythm.Step>
    readonly duration: number
    readonly audible: boolean
}

// Euclid's controls area: the pattern tiles, the circle of the selected lane, the lanes and the selected lane's rhythm
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, box, parameters, fields, ui, theme, project, boxes, clipboard, shortcuts, edit, mark} = context
    const factory = DefaultFactory.of(context)
    const pattern = parameters.number("pattern")
    const length = parameters.number("length")
    const rate = parameters.number("rate")
    const seed = fields.number("seed")
    const lanesField = box.field("lanes").unwrap("lanes")
    const grooveOf = (index: int): PluginEditorContext.Pointer => fields.pointer(`patterns.${index}.groove`)
    const lanesCache = new WeakMap<PluginEditorContext.Box, Lane>()
    const rhythmsCache = new WeakMap<PluginEditorContext.Box, Array<Rhythm>>()
    const laneOf = (lane: PluginEditorContext.Box): Lane => lanesCache.get(lane) ?? (() => {
        const created: Lane = {
            note: fields.number("note", lane), velocity: fields.number("velocity", lane),
            chance: fields.number("chance", lane), gate: fields.number("gate", lane)
        }
        lanesCache.set(lane, created)
        return created
    })()
    const rhythmOf = (lane: PluginEditorContext.Box, index: int): Rhythm => {
        const rhythms = rhythmsCache.get(lane) ?? Arrays.create(at => {
            const suffix = Euclid.suffixOf(at)
            const number = (key: string): NumberField => fields.number(`${key}${suffix}`, lane)
            return {
                steps: number("steps"), pulses: number("pulses"), rotate: number("rotate"), rate: number("rate"),
                accents: number("accents"), accentRotate: number("accentRotate"), bursts: number("bursts"),
                burstRotate: number("burstRotate"), repeats: number("repeats"), fade: number("fade"),
                mute: fields.boolean(`mute${suffix}`, lane), solo: fields.boolean(`solo${suffix}`, lane)
            }
        }, Euclid.Patterns)
        rhythmsCache.set(lane, rhythms)
        return rhythms[index]
    }
    const changed = lifecycle.own(new Notifier<void>())
    const observe = (observer: Exec): Subscription => changed.subscribe(observer)
    const schedule = lifecycle.own(deferNextFrame(() => changed.notify()))
    lifecycle.own(project.subscribeToUpdates(() => changed.notify()))
    let selected: int = 0
    let edited: int = Math.max(0, pattern.getValue())
    lifecycle.own(fields.number("pattern").subscribe(owner => {
        if (owner.getValue() >= 0) {edited = owner.getValue()}
        schedule.request()
    }))
    const lanes = (): ReadonlyArray<PluginEditorContext.Box> => boxes.collect(lanesField)
    const lane = (): Option<PluginEditorContext.Box> => {
        const all = lanes()
        return Option.wrap(all[Math.min(selected, all.length - 1)])
    }
    const rhythm = (): Option<Rhythm> => lane().map(each => rhythmOf(each, edited))
    const reported = {active: pattern.getValue(), waiting: Euclid.NoPattern, fresh: false}
    const reporting = (): boolean => project.isPlaying.getValue() && reported.fresh
    const playingPattern = (): int => reporting() ? reported.active : pattern.getValue()
    const labelOf = (note: int): string => project.noteName(note).unwrapOrElse(() => MidiKeys.toFullString(note))
    const head = (title: string, group: string): Array<HTMLElement> => [
        <section className={group}/>,
        <h3 className={Html.buildClassList("head", group)}>{title}</h3>
    ]
    const control = (caption: string, child: HTMLElement, ...classes: Array<string>): HTMLElement => (
        <div className={Html.buildClassList("control", ...classes)}>
            <h3>{caption}</h3>
            {child}
        </div>
    )
    const at = (column: int, row: int): Array<string> => [`column-${column}`, `row-${row}`]
    const parameter = (caption: string, field: PluginEditorContext.Parameter<number>, area: string): HTMLElement =>
        control(caption, factory.parameterLabel(field), area)
    const numberIn = (text: string): Optional<number> => {
        const match = /-?\d+(?:[.,]\d+)?/.exec(text)
        return isDefined(match) ? parseFloat(match[0].replace(",", ".")) : undefined
    }
    const value = (min: number, max: number, step: number, print: (value: number) => readonly [string, string],
                   get: () => number, set: (value: number) => void, parse = numberIn): HTMLElement =>
        factory.valueLabel({min, max, step, print, parse, get, set, available: () => lane().nonEmpty()}, observe)
    const integer = (value: number): readonly [string, string] => [String(Math.round(value)), ""]
    const percent = (value: number): readonly [string, string] => [String(Math.round(value * 100)), "%"]
    const fromPercent = (text: string): Optional<number> => {
        const parsed = numberIn(text)
        return isDefined(parsed) ? parsed / 100 : undefined
    }
    const rhythmValue = (pick: (rhythm: Rhythm) => NumberField, min: int, max: int): HTMLElement =>
        value(min, max, 1, integer, () => rhythm().mapOr(each => pick(each).getValue(), 0),
            next => rhythm().ifSome(each => pick(each).setValue(Math.round(next))))
    const laneValue = (pick: (lane: Lane) => NumberField, min: number): HTMLElement =>
        value(min, 1, 0.01, percent, () => lane().mapOr(each => pick(laneOf(each)).getValue(), 0),
            next => lane().ifSome(each => pick(laneOf(each)).setValue(next)), fromPercent)
    const choice = (names: ReadonlyArray<string>, field: () => Option<NumberField>): HTMLElement =>
        factory.choiceLabel({
            names, get: () => field().mapOr(each => each.getValue(), 0),
            set: index => field().ifSome(each => each.setValue(index)),
            available: () => lane().nonEmpty()
        }, observe)
    const noteMenu = (): HTMLElement => {
        const noteEntry = (note: int): PluginEditorContext.MenuEntry => ({
            label: project.noteName(note).mapOr(name => `${MidiKeys.toFullString(note)}  ${name}`, MidiKeys.toFullString(note)),
            checked: lane().mapOr(each => laneOf(each).note.getValue() === note, false),
            action: () => edit(() => lane().ifSome(each => laneOf(each).note.setValue(note)))
        })
        const octaveEntry = (octave: int): PluginEditorContext.MenuEntry => ({
            label: `${MidiKeys.toFullString(octave * 12)} to ${MidiKeys.toFullString(Math.min(127, octave * 12 + 11))}`,
            checked: lane().mapOr(each => Math.floor(laneOf(each).note.getValue() / 12) === octave, false),
            children: () => Arrays.create(index => octave * 12 + index, 12).filter(note => note < 128).map(noteEntry)
        })
        return factory.valueMenu(() => lane().mapOr(each => labelOf(laneOf(each).note.getValue()), "–"),
            () => Arrays.create(octave => octaveEntry(octave), 11), observe)
    }
    const factor = (): number => Euclid.GlobalFactors[rate.getValue()] ?? 1
    const stepDuration = (rhythm: Rhythm): number => (Euclid.ValueQuarters[rhythm.rate.getValue()] ?? 0.25) * 960 / factor()
    const stepOf = ({steps, duration}: Tracked): int => {
        if (!project.isPlaying.getValue() || playingPattern() < 0 || steps.length === 0) {return -1}
        const bars = length.getValue()
        const position = Math.max(0, project.position.getValue())
        const local = bars > 0 ? position % (bars * 240 / factor()) : position
        return Math.floor(local / duration) % steps.length
    }
    const stepsOf = (each: PluginEditorContext.Box, index: int): ReadonlyArray<EuclidRhythm.Step> => {
        const rhythm = rhythmOf(each, index)
        return EuclidRhythm.steps({
            steps: rhythm.steps.getValue(), pulses: rhythm.pulses.getValue(), rotate: rhythm.rotate.getValue(),
            accents: rhythm.accents.getValue(), accentRotate: rhythm.accentRotate.getValue(),
            bursts: rhythm.bursts.getValue(), burstRotate: rhythm.burstRotate.getValue()
        })
    }
    const audibleIn = (all: ReadonlyArray<PluginEditorContext.Box>, index: int) => {
        const soloed = all.some(other => rhythmOf(other, index).solo.getValue())
        return (each: PluginEditorContext.Box): boolean => {
            const {mute, solo} = rhythmOf(each, index)
            return !mute.getValue() && (solo.getValue() || !soloed)
        }
    }
    const sounding = (tracked: Tracked): boolean => {
        const step = stepOf(tracked)
        if (step < 0 || !tracked.audible) {return false}
        return laneOf(tracked.lane).gate.getValue() === 0 ? tracked.steps[step]?.hit === true : tracked.steps.some(entry => entry.hit)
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
        const playing = Math.max(0, playingPattern())
        const audible = audibleIn(all, playing)
        tracked = all.map((each, index) => ({
            lane: each, dot: rowDots[index], steps: stepsOf(each, playing),
            duration: stepDuration(rhythmOf(each, playing)), audible: audible(each)
        })).filter(entry => isDefined(entry.dot))
    }
    const renderList = (): void => {
        const all = lanes()
        const audible = audibleIn(all, edited)
        const signature = all.map(each => [boxes.uuidOf(each), laneOf(each).note.getValue(),
            project.noteName(laneOf(each).note.getValue()).unwrapOrElse(""), rhythmOf(each, edited).mute.getValue(),
            rhythmOf(each, edited).solo.getValue(), audible(each)
        ].join(":")).join("|") + `#${edited}`
        const current = Math.min(selected, all.length - 1)
        if (signature === rendering) {
            rowElements.forEach((row, index) => row.classList.toggle("selected", index === current))
            return
        }
        rendering = signature
        rows.terminate()
        const rendered = all.map((each, index) => {
            const toggle = (label: string, active: boolean, flip: Exec): HTMLElement => {
                const element: HTMLElement = <span className={Html.buildClassList("toggle", label === "S" && "solo", active && "active")}>
                    {label}
                </span>
                rows.ownAll(
                    Events.subscribe(element, "pointerdown", (event: PointerEvent) => {
                        if (!Events.isPrimaryButton(event)) {return}
                        event.stopPropagation()
                        edit(flip)
                    }),
                    ui.contextMenu(element, () => [], true))
                return element
            }
            const dot: HTMLElement = <span className="dot"/>
            const note = laneOf(each).note.getValue()
            const {mute, solo} = rhythmOf(each, edited)
            const row: HTMLElement = (
                <div className={Html.buildClassList("lane", !audible(each) && "silent")} tabIndex={-1}>
                    <span className="note">{MidiKeys.toFullString(note)}</span>
                    {dot}
                    <span className="name">{project.noteName(note).unwrapOrElse("")}</span>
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
                ui.contextMenu(row, () => [
                    {label: "Copy lane", action: () => clipboard.write(EuclidClipboard.LaneType, laneValues(each))},
                    {
                        label: "Paste lane", selectable: clipboard.pastable(EuclidClipboard.LaneType, EuclidClipboard.isLane),
                        action: () => clipboard.paste(EuclidClipboard.LaneType, EuclidClipboard.isLane, values => applyLane(each, values))
                    },
                    {label: "Delete lane", separatorBefore: true, shortcut: "delete-lane", action: () => deleteLane(each)}
                ])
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
        if (moved) {mark()}
        moved = false
    }
    lifecycle.ownAll(
        Events.subscribe(list, "pointermove", (event: PointerEvent) => dragging.ifSome(from => {
            const above = rowElements.filter(row => row.getBoundingClientRect().top <= event.clientY).length
            const to = Math.max(0, Math.min(lanes().length - 1, above - 1))
            if (to === from) {return}
            edit(() => boxes.move(lanes()[from], to), false)
            moved = true
            selected = to
            dragging = Option.wrap(to)
        })),
        Events.subscribe(list, "pointerup", endDrag),
        Events.subscribe(list, "pointercancel", endDrag),
        {terminate: endDrag}
    )
    const roll = (all: boolean): void => {edit(() => {
        const next = seed.getValue()
        seed.setValue(next + 1)
        const random = new Mulberry32(next)
        const targets = all ? lanes() : lane().mapOr(each => [each], [])
        targets.forEach(each => {
            const {steps, pulses, rotate, accents, accentRotate} = rhythmOf(each, edited)
            const count = random.nextElement([8, 12, 16, 16, 16, 24, 32])
            const hits = random.nextInt(1, Math.ceil(count * 0.75) + 1)
            steps.setValue(count)
            pulses.setValue(hits)
            rotate.setValue(random.nextInt(0, count))
            accents.setValue(random.nextInt(0, hits + 1))
            accentRotate.setValue(random.nextInt(0, hits))
        })
    })}
    const button = (label: string, action: Exec): HTMLElement => {
        const element: HTMLElement = <div className="button">{label}</div>
        lifecycle.own(Events.subscribe(element, "click", action))
        return element
    }
    const addLane = (): void => {edit(() => {
        if (lanes().length >= Euclid.MaxLanes) {return}
        const used = new Set(lanes().map(each => laneOf(each).note.getValue()))
        const start = lane().mapOr(each => laneOf(each).note.getValue(), 60)
        const note = Arrays.create(index => (start + index) % 128, 128).find(candidate => !used.has(candidate)) ?? start
        boxes.append(Euclid.LaneBox, lanesField, created => laneOf(created).note.setValue(note))
        selected = lanes().length - 1
        reveal = true
    })}
    const deleteLane = (target: PluginEditorContext.Box): void => {
        const index = lanes().indexOf(target)
        if (index < 0) {return}
        const focused = rowElements.some(row => row === document.activeElement)
        edit(() => boxes.remove(target))
        selected = Math.max(0, Math.min(index, lanes().length - 1))
        changed.notify()
        if (focused) {rowElements[selected]?.focus()}
    }
    const laneValues = (target: PluginEditorContext.Box): ReadonlyArray<number> => {
        const values = rhythmOf(target, edited)
        return Euclid.RhythmKeys.map(key => values[key].getValue())
    }
    const applyLane = (target: PluginEditorContext.Box, values: ReadonlyArray<number>): void => {
        if (!target.isAttached()) {return}
        mark()
        edit(() => {
            const rhythm = rhythmOf(target, edited)
            Euclid.RhythmKeys.forEach((key, index) => rhythm[key].setValue(values[index]))
        })
    }
    const focusedLane = (): Option<PluginEditorContext.Box> => {
        const index = rowElements.findIndex(row => row === document.activeElement)
        return index >= 0 ? Option.wrap(lanes()[index]) : Option.None
    }
    lifecycle.own(clipboard.install(list, EuclidClipboard.LaneType, EuclidClipboard.isLane, {
        canCopy: () => focusedLane().nonEmpty(),
        canPaste: () => focusedLane().nonEmpty(),
        copy: () => focusedLane().map(laneValues),
        paste: values => focusedLane().ifSome(each => applyLane(each, values))
    }))
    lifecycle.own(shortcuts.on(list, "delete-lane", () => focusedLane().mapOr(each => {
        deleteLane(each)
        return true
    }, false)))
    const patternValues = (index: int): EuclidClipboard.Pattern => ({
        rhythms: lanes().map(each => {
            const rhythm = rhythmOf(each, index)
            return [...Euclid.RhythmKeys.map(key => rhythm[key].getValue()),
                ...Euclid.FlagKeys.map(key => rhythm[key].getValue() ? 1 : 0)]
        }),
        groove: boxes.targetOf(grooveOf(index))
    })
    const applyPattern = (index: int, copied: EuclidClipboard.Pattern): void => {
        mark()
        edit(() => {
            lanes().forEach((each, at) => {
                const values = copied.rhythms[at]
                if (!isDefined(values)) {return}
                const rhythm = rhythmOf(each, index)
                Euclid.RhythmKeys.forEach((key, entry) => rhythm[key].setValue(values[entry]))
                Euclid.FlagKeys.forEach((key, entry) => rhythm[key].setValue(values[Euclid.RhythmKeys.length + entry] !== 0))
            })
            boxes.refer(grooveOf(index), isDefined(copied.groove) ? copied.groove : undefined)
        })
    }
    const exportPattern = (index: int): void => {
        const bars = length.getValue()
        const period = bars > 0 ? bars * 240 / factor() : Infinity
        const duration = bars > 0 ? period : 3840
        const all = lanes()
        const audible = audibleIn(all, index)
        const notes = EuclidNotes.of(all.map(each => {
            const rhythm = rhythmOf(each, index)
            const {note, velocity, gate} = laneOf(each)
            return {
                note: note.getValue(), velocity: velocity.getValue(), gate: gate.getValue(), audible: audible(each),
                steps: stepsOf(each, index), step: stepDuration(rhythm), repeats: rhythm.repeats.getValue(), fade: rhythm.fade.getValue()
            }
        }), duration, period)
        project.exportNotes(`Euclid ${index + 1}`, duration, notes)
    }
    const tiles: HTMLElement = <div className="tiles"/>
    const tileElements = Arrays.create(index => {
        const off = index === Euclid.Patterns
        const target = off ? Euclid.Off : index
        const tile: HTMLElement = <div className={Html.buildClassList("tile", off && "off")} tabIndex={-1}>
            {off ? "Off" : String(index + 1)}
        </div>
        lifecycle.ownAll(
            Events.subscribe(tile, "pointerdown", () => tile.focus()),
            Events.subscribe(tile, "click", () => {
                if (!off) {edited = index}
                edit(() => pattern.setValueAt(target, project.nextBar()))
            })
        )
        if (!off) {
            lifecycle.own(ui.contextMenu(tile, () => [
                {label: "Copy pattern", action: () => clipboard.write(EuclidClipboard.PatternType, patternValues(index))},
                {
                    label: "Paste pattern", selectable: clipboard.pastable(EuclidClipboard.PatternType, EuclidClipboard.isPattern),
                    action: () => clipboard.paste(EuclidClipboard.PatternType, EuclidClipboard.isPattern, copied => applyPattern(index, copied))
                },
                {label: "Export to Note Region", separatorBefore: true, action: () => exportPattern(index)}
            ]))
        }
        return tile
    }, Euclid.Patterns + 1)
    tiles.append(...tileElements)
    const focusedTile = (): Option<int> => {
        const index = tileElements.slice(0, Euclid.Patterns).findIndex(tile => tile === document.activeElement)
        return index >= 0 ? Option.wrap(index) : Option.None
    }
    lifecycle.own(clipboard.install(tiles, EuclidClipboard.PatternType, EuclidClipboard.isPattern, {
        canCopy: () => focusedTile().nonEmpty(),
        canPaste: () => focusedTile().nonEmpty(),
        copy: () => focusedTile().map(patternValues),
        paste: copied => focusedTile().ifSome(index => applyPattern(index, copied))
    }))
    lifecycle.ownAll(
        project.integers(Euclid.StateKey, ([active, waiting]) => {
            if (reported.fresh && reported.active === active && reported.waiting === waiting) {return}
            reported.active = active
            reported.waiting = waiting
            reported.fresh = true
            changed.notify()
        }),
        project.isPlaying.subscribe(() => {
            reported.fresh = false
            changed.notify()
        })
    )
    const updateTiles = (): void => {
        const active = playingPattern()
        const waiting = reporting() ? reported.waiting : Euclid.NoPattern
        tileElements.forEach((tile, index) => {
            const target = index === Euclid.Patterns ? Euclid.Off : index
            tile.classList.toggle("active", active === target)
            tile.classList.toggle("fired", waiting === target)
            tile.classList.toggle("edited", target === edited && active !== target)
        })
    }
    let playing: int = -1
    const display = factory.canvas(({context: graphics, width, height}) => {
        graphics.clearRect(0, 0, width, height)
        lane().ifSome(each => {
            const rhythm = rhythmOf(each, edited)
            EuclidCircle.paint(graphics, width, height, theme, {
                steps: stepsOf(each, edited), repeats: rhythm.repeats.getValue(), fade: rhythm.fade.getValue(), playing,
                caption: `${rhythm.pulses.getValue()}/${rhythm.steps.getValue()}`, rate: Euclid.Values[rhythm.rate.getValue()] ?? ""
            })
        })
    })
    const updatePlayhead = (): void => {
        const shown = lane().flatMap(each => Option.wrap(tracked.find(entry => entry.lane === each)))
        const step = edited === playingPattern() ? shown.mapOr(stepOf, -1) : -1
        if (step !== playing) {
            playing = step
            display.update()
        }
        tracked.forEach(entry => entry.dot.classList.toggle("on", sounding(entry)))
    }
    lifecycle.own(project.position.subscribe(updatePlayhead))
    lifecycle.own(observe(() => {
        renderList()
        track()
        updatePlayhead()
        updateTiles()
        display.update()
    }))
    const element: HTMLElement = (
        <div className={className}>
            {head("PATTERN", "pattern")}
            {tiles}
            {parameter("Length", length, "length")}
            {parameter("Rate", rate, "rate")}
            {control("Groove", factory.grooveMenu(() => grooveOf(edited), observe), "groove")}
            <header>{display.element}</header>
            {head("LANES", "lanes")}
            <div className="lanes-area">
                {list}
                <div className="buttons">
                    {button("+ Lane", addLane)}
                    {button("Roll Lane", () => roll(false))}
                    {button("Roll All", () => roll(true))}
                </div>
            </div>
            {head("NOTE", "note")}
            {control("Note", noteMenu(), ...at(7, 0))}
            {control("Gate", choice(Euclid.Gates, () => lane().map(each => laneOf(each).gate)), ...at(7, 1))}
            {control("Chance", laneValue(each => each.chance, 0), ...at(7, 2))}
            {head("PULSES", "pulses")}
            {control("Steps", rhythmValue(each => each.steps, 1, Euclid.MaxSteps), ...at(8, 0))}
            {control("Pulses", rhythmValue(each => each.pulses, 0, Euclid.MaxSteps), ...at(8, 1))}
            {control("Rotate", rhythmValue(each => each.rotate, 0, Euclid.MaxSteps - 1), ...at(8, 2))}
            {control("Rate", choice(Euclid.Values, () => rhythm().map(each => each.rate)), ...at(8, 3))}
            {head("ACCENT", "accent")}
            {control("Steps", rhythmValue(each => each.accents, 0, Euclid.MaxSteps), ...at(9, 0))}
            {control("Rotate", rhythmValue(each => each.accentRotate, 0, Euclid.MaxSteps - 1), ...at(9, 1))}
            {control("Velocity", laneValue(each => each.velocity, 0), ...at(9, 2))}
            {head("BURST", "burst")}
            {control("Bursts", rhythmValue(each => each.bursts, 0, Euclid.MaxSteps), ...at(10, 0))}
            {control("Rotate", rhythmValue(each => each.burstRotate, 0, Euclid.MaxSteps - 1), ...at(10, 1))}
            {control("Repeats", rhythmValue(each => each.repeats, Euclid.MinRepeats, Euclid.MaxRepeats), ...at(10, 2))}
            {control("Fade", value(-1, 1, 0.02, percent, () => rhythm().mapOr(each => each.fade.getValue(), 0),
                next => rhythm().ifSome(each => each.fade.setValue(next)), fromPercent), ...at(10, 3))}
        </div>
    )
    changed.notify()
    return element
}
