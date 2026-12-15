import css from "./SamplerZoneEditor.sass?inline"
import {
    Arrays, clamp, EmptyExec, Errors, Exec, int, isDefined, isNull, Notifier, Option, Optional, Point, Procedure, Provider, RuntimeNotifier, Subscription, Terminable, Terminator
} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html, Keyboard} from "@opendaw/lib-dom"
import {MidiKeys} from "@opendaw/lib-dsp"

import type {PluginEditorContext, Sample} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {SamplerBoxes} from "./SamplerBoxes"
import {SamplerDevice} from "./SamplerDevice"
import {SamplerExporter} from "./SamplerExporter"
import {SamplerImporter} from "./SamplerImporter"
import {SamplerModulationList} from "./SamplerModulationList"
import {SamplerText} from "./SamplerText"
import {SamplerValueLabel} from "./SamplerValueLabel"
import {SamplerVoiceStacks} from "./SamplerVoiceStacks"
import {SamplerZoneMap} from "./SamplerZoneMap"
import {SamplerZoneTable} from "./SamplerZoneTable"
import {SamplerZones} from "./SamplerZones"

const className = Html.adoptStyleSheet(css, "SamplerZoneEditor")

type Zone = SamplerBoxes.Zone
type Group = SamplerBoxes.Group
type NumberField = PluginEditorContext.Value<number>

type Origin = {
    readonly zone: Zone
    readonly keyLow: int
    readonly keyHigh: int
    readonly velocityLow: int
    readonly velocityHigh: int
    readonly rootKey: int
}

type Drag = {
    readonly edge: SamplerZoneMap.Edge
    readonly key: int
    readonly velocity: int
    readonly origins: ReadonlyArray<Origin>
    // the zones a click without a move collapses the selection to
    readonly collapse: Optional<ReadonlyArray<Zone>>
    // where the pointer went down, and whether the click before went down there too
    readonly at: Point
    readonly again: boolean
    readonly hit: Zone
}

type Band = {
    readonly key: int
    readonly velocity: int
    readonly keep: ReadonlyArray<Zone>
}

// start, end and the loop points of the focused zone, as shares of its sample
type Marker = { readonly field: NumberField, readonly unit: number }

type Pointer = { readonly x: number, readonly y: number, readonly width: number, readonly height: number }

type State = {
    entries: ReadonlyArray<SamplerZoneMap.Entry>
    selection: ReadonlyArray<Zone>
    focused: Optional<Zone>
    shownGroup: Optional<Group>
    pressed: int
    held: Terminable
    drag: Optional<Drag>
    dragMoved: boolean
    tableZones: ReadonlyArray<Zone>
    ownDrag: boolean
    lastClick: Optional<Point>
    band: Optional<Band>
    rect: Optional<SamplerZoneMap.Range>
    groupsSignature: string
    groupScope: Optional<PluginEditorContext.Scope>
    zonesSignature: string
    sampleRows: ReadonlyArray<[ReadonlyArray<Zone>, HTMLElement]>
    // the zones in the order of the device's table rows
    rows: ReadonlyArray<Zone>
    sounding: ReadonlySet<Zone>
    markerDrag: Optional<NumberField>
    markerMoved: boolean
    scheduled: boolean
}

const Cursors: Readonly<Record<SamplerZoneMap.Edge, string>> =
    {move: "", left: "ew-resize", right: "ew-resize", top: "ns-resize", bottom: "ns-resize"}
const EdgeReach = 5
const MaxKey = SamplerZoneMap.NumKeys - 1
const {RoundRobinNames, TriggerNames} = SamplerDevice
const MarkerReach = 6
const ClickReach = 3
const WavFiles: Parameters<PluginEditorContext.Services["openFiles"]>[0] = {types: [{description: "wav-file", accept: {"audio/wav": [".wav"]}}], multiple: true}

const {numberIn} = SamplerValueLabel
export const SamplerZoneEditor = (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, ui, project, theme, edit} = context
    const factory = DefaultFactory.of(context)
    const access = SamplerBoxes.accessOf(context)
    const label = context.fields.string("label")
    const refresh = lifecycle.own(new Notifier<void>())
    const observe = (update: Exec): Subscription => refresh.subscribe(update)
    const zoneViews = new WeakMap<PluginEditorContext.Box, Zone>()
    const groupViews = new WeakMap<PluginEditorContext.Box, Group>()
    const zoneOf = (box: PluginEditorContext.Box): Zone => {
        const known = zoneViews.get(box)
        if (isDefined(known)) {return known}
        const view = SamplerBoxes.zone(access, box)
        zoneViews.set(box, view)
        return view
    }
    const groupView = (box: PluginEditorContext.Box): Group => {
        const known = groupViews.get(box)
        if (isDefined(known)) {return known}
        const view = SamplerBoxes.group(access, box)
        groupViews.set(box, view)
        return view
    }
    const allZones = (): ReadonlyArray<Zone> => context.boxes.collect(SamplerBoxes.zonesField(access)).map(zoneOf)
    const allGroups = (): ReadonlyArray<Group> => context.boxes.collect(SamplerBoxes.groupsField(access)).map(groupView)
    const inGroup = (zone: Zone, group: Group): boolean => access.boxes.targetField(zone.group) === group.zones
    const groupOf = (zone: Zone): Optional<Group> => allGroups().find(group => inGroup(zone, group))
    const readEntries = (): ReadonlyArray<SamplerZoneMap.Entry> => {
        const groups = allGroups()
        return SamplerZoneMap.entries(allZones(), zone => groups.find(group => inGroup(zone, group)))
    }
    const byUuid = (left: Zone, right: Zone): int => {
        const [first, second] = [access.boxes.uuidOf(left.box), access.boxes.uuidOf(right.box)]
        return first < second ? -1 : first > second ? 1 : 0
    }
    const state: State = {
        entries: readEntries(), selection: Arrays.empty(), focused: undefined, shownGroup: undefined, pressed: -1,
        held: Terminable.Empty, drag: undefined, dragMoved: false, tableZones: Arrays.empty(), ownDrag: false,
        lastClick: undefined, band: undefined, rect: undefined, groupsSignature: "", groupScope: undefined,
        zonesSignature: "", sampleRows: Arrays.empty(), rows: Arrays.empty(), sounding: new Set(), markerDrag: undefined,
        markerMoved: false, scheduled: false
    }
    // a menu gives the focus back to where it was before, so the window takes it after its own actions
    const takeFocus = (): void => queueMicrotask(() => element.focus({preventScroll: true}))
    const sampleControls = lifecycle.own(new Terminator())
    const mapState = (): SamplerZoneMap.State => ({
        entries: state.entries, selection: new Set(state.selection),
        group: isDefined(state.shownGroup) ? state.shownGroup.index.getValue() : -1, pressed: state.pressed,
        rect: state.rect, isNoteOn: key => project.isNoteOn(key), sounding: state.sounding
    })
    const shownZones = (): ReadonlyArray<Zone> => allZones()
        .filter(zone => !isDefined(state.shownGroup) || inGroup(zone, state.shownGroup))
    const union = (first: ReadonlyArray<Zone>, second: ReadonlyArray<Zone>): ReadonlyArray<Zone> =>
        [...first, ...second.filter(zone => !first.includes(zone))]
    const select = (zones: ReadonlyArray<Zone>, focus?: Zone, relist: boolean = true): void => {
        state.selection = zones
        state.lastClick = undefined
        state.focused = focus ?? (isDefined(state.focused) && zones.includes(state.focused) ? state.focused : zones.at(0))
        if (relist) {listRows()}
    }
    // cmd or ctrl adds the zones or takes them out again
    const toggleSelect = (zones: ReadonlyArray<Zone>): void => {
        if (zones.every(zone => state.selection.includes(zone))) {
            select(state.selection.filter(zone => !zones.includes(zone)))
        } else {
            select(union(state.selection, zones), zones[0])
        }
    }
    const hasModifier = (event: MouseEvent): boolean => event.shiftKey || event.metaKey || event.ctrlKey
    const framesOf = (zone: Zone): Optional<SamplerZoneTable.Frames> =>
        project.audioFile(zone.file).flatMap(file => file.info).unwrapOrUndefined()
    const mapDisplay = factory.canvas(({context: graphics, width, height, devicePixelRatio}) =>
        SamplerZoneMap.paint(graphics, width, height, devicePixelRatio, mapState(), theme))
    const keysDisplay = factory.canvas(({context: graphics, width, height, devicePixelRatio}) =>
        SamplerZoneMap.paintKeyboard(graphics, width, height, devicePixelRatio, mapState(), theme))
    const waveformDisplay = factory.canvas(({context: graphics, width, height, devicePixelRatio}) =>
        SamplerZoneMap.paintWaveform(graphics, width, height, devicePixelRatio, state.focused, theme,
            zone => project.audioFile(zone.file)))
    const displays: ReadonlyArray<PluginEditorContext.Display> = [mapDisplay, keysDisplay, waveformDisplay]
    const map = mapDisplay.element
    const keys = keysDisplay.element
    const waveform = waveformDisplay.element
    const playheads: HTMLCanvasElement = <canvas className="playheads"/>
    const readout: HTMLElement = <span className="readout"/>
    const mapFrame: HTMLElement = <div className="display map">{map}{readout}</div>
    const sampleLabel: HTMLElement = <span className="file-name"/>
    const presetName: HTMLElement = (
        <span className="preset" ondblclick={(event: MouseEvent) => ui.floatingInput(presetName, label.getValue(), {at: event})
            .then(text => {
                const typed = text.trim()
                if (typed.length > 0 && typed !== label.getValue() && context.box.isAttached()) {
                    edit(() => label.setValue(typed))
                }
            }, EmptyExec)}/>
    )
    const sampleCount: HTMLElement = <span className="samples"/>
    const selectionLabel: HTMLElement = <span className="count"/>
    const newGroupName = (): string => {
        const names = allGroups().map(group => group.label.getValue())
        const free = (number: int): int => names.includes(`Group ${number}`) ? free(number + 1) : number
        return `Group ${free(names.length + 1)}`
    }
    const addGroup: HTMLElement = (
        <div className="add" onclick={() => edit(() => {SamplerZones.createGroup(access, newGroupName())})}>{factory.icon("Add")}</div>
    )
    const groupList: HTMLElement = <div className="rows"/>
    const zoneList: HTMLElement = <div className="rows"/>
    const waveformFrame: HTMLElement = (
        <div className="display waveform">
            {waveform}
            {playheads}
            {sampleLabel}
        </div>
    )
    const schedule = (): void => {
        if (state.scheduled) {return}
        state.scheduled = true
        queueMicrotask(() => {
            state.scheduled = false
            refresh.notify()
        })
    }
    const fileNameOf = (zone: Zone): string => project.audioFile(zone.file).mapOr(({name}) => name, "No sample")
    const updateGroups = (): void => {
        const groups = allGroups()
        const zones = allZones()
        const signature = `${isDefined(state.shownGroup) ? state.shownGroup.index.getValue() : -1}|` + groups.map(group =>
            `${group.index.getValue()}/${group.label.getValue()}/${SamplerBoxes.count(access, group.zones)}`).join("|") + `|${zones.length}`
        if (signature === state.groupsSignature) {return}
        state.groupsSignature = signature
        state.groupScope?.terminate()
        const scope = context.scope()
        state.groupScope = scope
        const scoped = DefaultFactory.of(scope.context)
        const stop = (event: Event): void => event.stopPropagation()
        const pick = (group: Group, names: ReadonlyArray<string>, field: NumberField): HTMLElement => (
            <span className="setting" onclick={stop} ondblclick={stop}>
                {scoped.choiceLabel({
                    names, get: () => field.getValue(), set: index => field.setValue(index),
                    available: () => group.box.isAttached()
                }, observe, {unavailable: "Select a sample zone first"})}
            </span>
        )
        const choke = (group: Group): HTMLElement => (
            <span className="setting" onclick={stop} ondblclick={stop}>
                {scoped.valueLabel({
                    min: 0, max: 16, step: 1,
                    print: value => value === 0 ? ["Off", ""] : [String(value), ""],
                    parse: text => /off/i.test(text) ? 0 : numberIn(text),
                    get: () => group.choke.getValue(), set: value => group.choke.setValue(Math.round(value)),
                    available: () => group.box.isAttached()
                }, observe)}
            </span>
        )
        const row = (group: Optional<Group>, name: string, count: int): HTMLElement => {
            const swatch: HTMLElement = <i/>
            swatch.style.setProperty("--group-color",
                theme.color(SamplerZoneMap.groupColor(isDefined(group) ? group.index.getValue() : -1)))
            return (
                <div className={Html.buildClassList("row", group === state.shownGroup && "active")} onclick={() => {
                    state.shownGroup = group
                    if (isDefined(group)) {select(state.selection.filter(zone => inGroup(zone, group)))}
                    refresh.notify()
                }} ondblclick={(event: MouseEvent) => {
                    if (!isDefined(group)) {return}
                    const field = group.label
                    ui.floatingInput(groupList, field.getValue(), {at: event}).then(text => {
                        const typed = text.trim()
                        if (typed.length > 0 && typed !== field.getValue() && group.box.isAttached()) {
                            edit(() => field.setValue(typed))
                        }
                    }, EmptyExec)
                }}>
                    {swatch}
                    <span>{name}</span>
                    <span className="count">{String(count)}</span>
                    {isDefined(group) ? pick(group, RoundRobinNames, group.roundRobin) : <span/>}
                    {isDefined(group) ? choke(group) : <span/>}
                    {isDefined(group) ? pick(group, TriggerNames, group.trigger) : <span/>}
                    {isDefined(group) && groups.length > 1 && (
                        <div className="remove" onclick={(event: MouseEvent) => {
                            event.stopPropagation()
                            removeGroup(group)
                        }}>{factory.icon("Close")}</div>
                    )}
                </div>
            )
        }
        groupList.replaceChildren(row(undefined, "All", zones.length),
            ...groups.map(group => row(group, group.label.getValue(), SamplerBoxes.count(access, group.zones))), addGroup)
    }
    // one row per sample, a click selects every zone that plays it
    const updateZones = (): void => {
        const samples = new Map<string, Array<Zone>>()
        shownZones().forEach(zone => {
            const sample = `${context.boxes.targetOf(zone.file) ?? ""}/${zone.enabled.getValue()}`
            samples.set(sample, [...(samples.get(sample) ?? Arrays.empty()), zone])
        })
        const signature = Array.from(samples, ([sample, zones]) =>
            `${sample}/${fileNameOf(zones[0])}/${zones.map(zone => `${access.boxes.uuidOf(zone.box)}${zone.enabled.getValue()}`).join(",")}`).join("|")
        if (signature !== state.zonesSignature) {
            state.zonesSignature = signature
            sampleControls.terminate()
            state.sampleRows = Array.from(samples, ([_, zones]) => {
                const row: HTMLElement = (
                    <div className={Html.buildClassList("row", zones.every(zone => !zone.enabled.getValue()) && "off")}
                         onclick={(event: MouseEvent) => {
                             if (hasModifier(event)) {toggleSelect(zones)} else {select(zones, zones[0])}
                             refresh.notify()
                         }}>
                        <span>{fileNameOf(zones[0]).replace(/\.[A-Za-z0-9]+$/, "")}</span>
                        <span className="count">{String(zones.length)}</span>
                        <div className="remove" title="Delete Sample" onclick={(event: MouseEvent) => {
                            event.stopPropagation()
                            removeSample(zones[0])
                        }}>{factory.icon("Delete")}</div>
                    </div>
                )
                sampleControls.ownAll(
                    ui.sampleSource(row, () => {
                        state.ownDrag = isDefined(access.boxes.targetOf(zones[0].file))
                        return zones[0].file
                    }),
                    Events.subscribe(row, "dragend", () => {state.ownDrag = false}))
                return [zones, row]
            })
            zoneList.replaceChildren(...state.sampleRows.map(([_, row]) => row))
        }
        const {focused} = state
        state.sampleRows.forEach(([zones, row]) => {
            row.classList.toggle("active", isDefined(focused) && zones.includes(focused))
            row.classList.toggle("selected", zones.every(zone => state.selection.includes(zone)))
        })
        const active = state.sampleRows.find(([zones]) => isDefined(focused) && zones.includes(focused))?.[1]
        if (isDefined(active) && !isDefined(state.drag) && !isDefined(state.band)) {
            if (active.offsetTop < zoneList.scrollTop + 8) {
                zoneList.scrollTop = active.offsetTop - 8
            } else if (active.offsetTop + active.offsetHeight > zoneList.scrollTop + zoneList.clientHeight - 8) {
                zoneList.scrollTop = active.offsetTop + active.offsetHeight - zoneList.clientHeight + 8
            }
        }
    }
    const turnOrder = (zone: Zone): ReadonlyArray<Zone> => SamplerZoneMap.robinsOf(mapState(), zone)
        .toSorted((left, right) => left.sequence.getValue() - right.sequence.getValue() || byUuid(left, right))
    // the rows are listed when the selection is made, so an edit neither reorders them nor drops one
    const listRows = (): void => {
        state.entries = readEntries()
        const shown = new Set(state.selection)
        if (isDefined(state.focused)) {turnOrder(state.focused).forEach(zone => shown.add(zone))}
        state.tableZones = Array.from(shown)
            .toSorted((left, right) => left.keyLow.getValue() - right.keyLow.getValue()
                || left.velocityLow.getValue() - right.velocityLow.getValue()
                || left.sequence.getValue() - right.sequence.getValue() || byUuid(left, right))
    }
    const tableRows = (): ReadonlyArray<Zone> => {
        state.tableZones = state.tableZones.filter(zone => zone.box.isAttached())
        return state.tableZones
    }
    const pointerOf = (canvas: HTMLCanvasElement, event: MouseEvent): Pointer => {
        const {left, top, width, height} = canvas.getBoundingClientRect()
        return {x: event.clientX - left, y: event.clientY - top, width, height}
    }
    const addSamples = (group: Optional<Group>, samples: ReadonlyArray<Sample>): ReadonlyArray<Zone> => {
        const created: { zones: ReadonlyArray<Zone> } = {zones: Arrays.empty()}
        if (samples.length === 0 || !context.box.isAttached()) {return created.zones}
        edit(() => {created.zones = SamplerZones.addSamples(access, isDefined(group) && group.box.isAttached() ? group : undefined, samples)})
        return created.zones
    }
    // on the waveform a drop replaces the sample, on a range it joins, on the empty map it takes the key
    const dropped = (event: DragEvent): Procedure<ReadonlyArray<Sample>> => {
        const target = event.target
        const within = (container: HTMLElement): boolean => target instanceof Node && container.contains(target)
        const row = within(waveformFrame) ? state.focused : undefined
        const onStack = isDefined(target) && within(zoneTable.element)
            ? zoneTable.zoneAt(target).unwrapOrUndefined() ?? state.focused : undefined
        const group = state.shownGroup
        const {x, y, width, height} = pointerOf(map, event)
        const onMap = within(mapFrame)
        // a sample of the instrument let go anywhere but on a place for it is a drag that was given up
        const own = state.ownDrag
        state.ownDrag = false
        const hit = onMap ? SamplerZoneMap.hit(mapState(), x, y, width, height, 0).mapOr(({zones}) => zones.at(0), undefined) : undefined
        const key = onMap ? SamplerZoneMap.keyAt(x, width) : undefined
        const velocity = SamplerZoneMap.velocityAt(y, height)
        // a lone zone over the whole keyboard is no place to join: the drop names a key
        const covering = isDefined(hit) && hit.keyLow.getValue() === 0 && hit.keyHigh.getValue() === MaxKey
        const range = onStack ?? (covering ? undefined : hit)
        const gapAt = (zones: ReadonlyArray<Zone>, at: int): [int, int] => {
            const others = readEntries().filter(entry => !zones.some(zone => zone.box === entry.zone.box)
                && entry.keyLow <= at && entry.keyHigh >= at)
            const low = Math.max(SamplerZoneMap.MinVelocity, ...others.filter(entry => entry.velocityHigh < velocity).map(entry => entry.velocityHigh + 1))
            const high = Math.min(SamplerZoneMap.MaxVelocity, ...others.filter(entry => entry.velocityLow > velocity).map(entry => entry.velocityLow - 1))
            return [low, high]
        }
        return samples => {
            if (samples.length === 0 || !context.box.isAttached()) {return}
            if (own && !onMap && !isDefined(row) && !isDefined(onStack)) {return}
            const created: { zones: ReadonlyArray<Zone> } = {zones: Arrays.empty()}
            if (isDefined(row)) {
                if (!row.box.isAttached()) {return}
                edit(() => {
                    SamplerZones.replaceSample(access, [row], samples[0])
                    created.zones = SamplerZones.addToStack(access, row, samples.slice(1))
                })
                added(created.zones)
                refresh.notify()
                return
            }
            edit(() => {
                if (isDefined(range) && range.box.isAttached()) {
                    created.zones = SamplerZones.addToStack(access, range, samples)
                    return
                }
                const zones = SamplerZones.addSamples(access, isDefined(group) && group.box.isAttached() ? group : undefined, samples, key)
                if (isDefined(key) && !covering) {
                    const [low, high] = gapAt(zones, key)
                    const whole = (zone: Zone): boolean => zone.velocityLow.getValue() === SamplerZoneMap.MinVelocity
                        && zone.velocityHigh.getValue() === SamplerZoneMap.MaxVelocity
                    zones.filter(zone => zone.keyLow.getValue() === key && low <= high && whole(zone)).forEach(zone => {
                        zone.velocityLow.setValue(low)
                        zone.velocityHigh.setValue(high)
                    })
                }
                created.zones = zones
            })
            added(created.zones)
        }
    }
    const removeGroup = async (group: Group): Promise<void> => {
        const count = SamplerBoxes.count(access, group.zones)
        if (count > 0 && !await RuntimeNotifier.approve({
            headline: "Delete Group",
            message: `'${group.label.getValue()}' has ${SamplerText.count(count, "sample zone", "sample zones")}. `
                + `${count === 1 ? "It is" : "They are"} deleted with the group.`,
            approveText: "Delete"
        })) {return}
        if (!group.box.isAttached()) {return}
        if (state.shownGroup === group) {state.shownGroup = undefined}
        edit(() => {SamplerZones.removeGroup(access, group)})
        refresh.notify()
    }
    const removeSample = async (zone: Zone): Promise<void> => {
        const file = context.boxes.targetOf(zone.file)
        const zones = allZones().filter(other => context.boxes.targetOf(other.file) === file)
        const playing = zones.filter(other => other.enabled.getValue()).length
        if (playing > 0 && !await RuntimeNotifier.approve({
            headline: "Delete Sample",
            message: `'${fileNameOf(zone)}' plays in ${SamplerText.count(playing, "sample zone", "sample zones")}. `
                + `${playing === 1 ? "It is" : "They are"} deleted with the sample.`,
            approveText: "Delete"
        })) {return}
        const attached = zones.filter(other => other.box.isAttached())
        if (attached.length === 0) {return}
        edit(() => SamplerZones.remove(access, attached))
        select(state.selection.filter(other => !attached.includes(other)))
        refresh.notify()
    }
    const markers = (zone: Zone): ReadonlyArray<Marker> => {
        const frames = framesOf(zone)
        if (!isDefined(frames) || frames.numFrames === 0) {return Arrays.empty()}
        const {sampleStart, sampleEnd, loopStart, loopEnd, loopMode, oneShot} = zone
        const unit = (field: NumberField): number => Math.min(field.getValue(), frames.numFrames) / frames.numFrames
        const start = unit(sampleStart), end = Math.max(start, unit(sampleEnd))
        const edges: ReadonlyArray<Marker> = [{field: sampleStart, unit: start}, {field: sampleEnd, unit: end}]
        if (loopMode.getValue() === 0 || oneShot.getValue()) {return edges}
        const from = clamp(unit(loopStart), start, end), to = clamp(unit(loopEnd), from, end)
        return [{field: loopStart, unit: from}, {field: loopEnd, unit: to}, ...edges]
    }
    const isLoopField = (field: NumberField): boolean =>
        isDefined(state.focused) && (field === state.focused.loopStart || field === state.focused.loopEnd)
    // where a loop point sits on the start or the end, the upper half grabs the loop point
    const markerAt = (event: PointerEvent): Optional<Marker> => {
        const focused = state.focused
        if (!isDefined(focused)) {return undefined}
        const {x, y, width, height} = pointerOf(waveform, event)
        const near = markers(focused).map(marker => ({marker, distance: Math.abs(marker.unit * width - x)}))
            .filter(({distance}) => distance <= MarkerReach)
        const loops = focused.loopMode.getValue() !== 0 && y < height * 0.5
        const isEnd = (field: NumberField): boolean => field === focused.sampleEnd || field === focused.loopEnd
        // of two markers on one spot the one that can still move that way: the end to the right, the start to the left
        const rank = ({marker}: { marker: Marker }): int =>
            (isLoopField(marker.field) === loops ? 0 : 2) + (isEnd(marker.field) === (x >= marker.unit * width) ? 0 : 1)
        return near.toSorted((left, right) => left.distance - right.distance || rank(left) - rank(right)).at(0)?.marker
    }
    const updateLabels = (): void => {
        const zones = allZones()
        const files = new Set(zones.map(zone => context.boxes.targetOf(zone.file)).filter(isDefined))
        const used = new Set(zones.filter(zone => zone.enabled.getValue()).map(zone => context.boxes.targetOf(zone.file)).filter(isDefined))
        presetName.textContent = label.getValue()
        sampleCount.textContent = `${SamplerText.count(files.size, "sample", "samples")}, ${files.size - used.size} unused`
        selectionLabel.textContent = `${state.selection.length} of ${SamplerText.count(zones.length, "sample zone", "sample zones")} selected`
        const zone = state.focused
        const robins = isDefined(zone) ? turnOrder(zone) : Arrays.empty()
        // zones on the same range take turns when their group has a round robin, else they sound together
        const robin = isDefined(zone) && (groupOf(zone)?.roundRobin.getValue() ?? 0) !== 0
        const role = robin ? "round robin" : "layer"
        sampleLabel.textContent = !isDefined(zone) ? "No sample zone selected" : robins.length > 1
            ? `${fileNameOf(zone)} (${role} ${robins.indexOf(zone) + 1} of ${robins.length})` : fileNameOf(zone)
    }
    // a sample that finishes loading brings its waveform and its length
    const watched = new Set<string>()
    const watchLoaders = (): void => allZones().forEach(zone => {
        const uuid = context.boxes.targetOf(zone.file)
        if (!isDefined(uuid) || watched.has(uuid)) {return}
        watched.add(uuid)
        lifecycle.own(project.subscribeAudioFile(zone.file, fileState => {
            if (fileState.type === "loaded") {schedule()}
        }))
    })
    const update = (): void => {
        state.entries = readEntries()
        state.rows = allZones().toSorted(byUuid)
        watchLoaders()
        const attached = state.selection.filter(zone => zone.box.isAttached())
        if (attached.length !== state.selection.length) {select(attached)}
        if (isDefined(state.shownGroup) && !state.shownGroup.box.isAttached()) {state.shownGroup = undefined}
        updateGroups()
        updateZones()
        updateLabels()
        displays.forEach(display => display.update())
    }
    const applyDrag = ({edge, key, velocity, origins}: Drag, toKey: int, toVelocity: int): void => {
        const keyDelta = edge === "move"
            ? clamp(toKey - key, -Math.min(...origins.map(origin => origin.keyLow)),
                MaxKey - Math.max(...origins.map(origin => origin.keyHigh))) : toKey - key
        const velocityDelta = edge === "move"
            ? clamp(toVelocity - velocity, SamplerZoneMap.MinVelocity - Math.min(...origins.map(origin => origin.velocityLow)),
                SamplerZoneMap.MaxVelocity - Math.max(...origins.map(origin => origin.velocityHigh))) : toVelocity - velocity
        origins.forEach(({zone, keyLow, keyHigh, velocityLow, velocityHigh, rootKey}) => {
            if (edge === "move") {
                zone.keyLow.setValue(keyLow + keyDelta)
                zone.keyHigh.setValue(keyHigh + keyDelta)
                zone.rootKey.setValue(clamp(rootKey + keyDelta, 0, MaxKey))
                zone.velocityLow.setValue(velocityLow + velocityDelta)
                zone.velocityHigh.setValue(velocityHigh + velocityDelta)
            } else if (edge === "left") {
                zone.keyLow.setValue(clamp(keyLow + keyDelta, 0, keyHigh))
            } else if (edge === "right") {
                zone.keyHigh.setValue(clamp(keyHigh + keyDelta, keyLow, MaxKey))
            } else if (edge === "top") {
                zone.velocityHigh.setValue(clamp(velocityHigh + velocityDelta, velocityLow, SamplerZoneMap.MaxVelocity))
            } else {
                zone.velocityLow.setValue(clamp(velocityLow + velocityDelta, SamplerZoneMap.MinVelocity, velocityHigh))
            }
        })
    }
    const play = (event: PointerEvent): void => {
        const {x, y, width, height} = pointerOf(keys, event)
        const key = SamplerZoneMap.keyboardKeyAt(x, y, width, height)
        if (key === state.pressed) {return}
        state.held.terminate()
        state.pressed = key
        // lower on the key is louder, as on the studio's keyboard
        const velocity = clamp(0.25 + 0.75 * y / height, 0.0, 1.0)
        state.held = project.audition(key, velocity)
        const answering = SamplerZoneMap.answering(mapState(), key, Math.max(1, Math.round(velocity * 127)))
        if (answering.length > 0) {select(answering)}
        refresh.notify()
    }
    const release = (): void => {
        if (state.pressed === -1) {return}
        state.held.terminate()
        state.held = Terminable.Empty
        state.pressed = -1
        refresh.notify()
    }
    const added = (created: ReadonlyArray<Zone>): void => {
        if (created.length === 0) {return}
        takeFocus()
        select(allZones().filter(zone => created.some(other => other.box === zone.box)))
        refresh.notify()
    }
    const browse = async (): Promise<void> => {
        const opened = await context.services.openFiles(WavFiles).then(files => Option.wrap(files), (error: unknown) =>
            Errors.isAbort(error) ? Option.None : Promise.reject(error))
        if (opened.isEmpty()) {return}
        added(addSamples(state.shownGroup, await context.services.importFiles(opened.unwrap())))
    }
    const record = async (): Promise<void> => {
        const recorded = await ui.recordSample()
        if (recorded.nonEmpty()) {added(addSamples(state.shownGroup, [recorded.unwrap()]))}
    }
    const recordInto = async (zone: Zone): Promise<void> => {
        const recorded = await ui.recordSample()
        if (recorded.isEmpty() || !zone.box.isAttached() || !context.box.isAttached()) {return}
        edit(() => SamplerZones.replaceSample(access, [zone], recorded.unwrap()))
        refresh.notify()
    }
    const voice = SamplerVoiceStacks.create(context)
    lifecycle.ownAll(
        refresh.subscribe(update),
        project.subscribeToNotes(keysDisplay.update),
        project.floats(SamplerDevice.PositionsKey, positions => {
            const playing = new Set<Zone>()
            for (let index = 0; index + 1 < positions.length && positions[index] >= 0; index += 2) {
                const zone = state.rows[positions[index]]
                if (isDefined(zone)) {playing.add(zone)}
            }
            if (playing.size !== state.sounding.size || [...playing].some(zone => !state.sounding.has(zone))) {
                state.sounding = playing
                mapDisplay.update()
            }
            const graphics = playheads.getContext("2d")
            if (isNull(graphics)) {return}
            const scale = devicePixelRatio
            playheads.width = playheads.clientWidth * scale
            playheads.height = playheads.clientHeight * scale
            const focused = state.focused
            const frames = isDefined(focused) ? framesOf(focused) : undefined
            SamplerZoneMap.paintPlayheads(graphics, playheads.width, playheads.height, scale, positions,
                isDefined(focused) ? state.rows.indexOf(focused) : -1, frames?.numFrames ?? 0, theme)
        }),
        project.subscribeToUpdates(schedule),
        label.subscribe(schedule),
        Events.subscribe(map, "pointerdown", (event: PointerEvent) => {
            if (!Events.isPrimaryButton(event)) {return}
            const {x, y, width, height} = pointerOf(map, event)
            const key = SamplerZoneMap.keyAt(x, width)
            const velocity = SamplerZoneMap.velocityAt(y, height)
            const lastClick = state.lastClick
            const again = isDefined(lastClick) && Math.abs(lastClick.x - x) <= ClickReach && Math.abs(lastClick.y - y) <= ClickReach
            map.setPointerCapture(event.pointerId)
            SamplerZoneMap.hit(mapState(), x, y, width, height, EdgeReach).match({
                none: () => {
                    const keep = hasModifier(event) ? state.selection : Arrays.empty<Zone>()
                    state.band = {key, velocity, keep}
                    state.rect = {keyLow: key, keyHigh: key, velocityLow: velocity, velocityHigh: velocity}
                    select(keep)
                },
                some: ({zones, edge}) => {
                    const anchor = state.focused
                    if (event.shiftKey && isDefined(anchor) && anchor.enabled.getValue() && !zones.includes(anchor)) {
                        const from = anchor, to = zones[0]
                        select(SamplerZoneMap.within(mapState(), {
                            keyLow: Math.min(from.keyLow.getValue(), to.keyLow.getValue()),
                            keyHigh: Math.max(from.keyHigh.getValue(), to.keyHigh.getValue()),
                            velocityLow: Math.min(from.velocityLow.getValue(), to.velocityLow.getValue()),
                            velocityHigh: Math.max(from.velocityHigh.getValue(), to.velocityHigh.getValue())
                        }), anchor)
                        return
                    }
                    if (hasModifier(event)) {
                        toggleSelect(zones)
                        return
                    }
                    const chosen = zones.every(zone => state.selection.includes(zone))
                    const collapse = chosen && state.selection.length > zones.length
                    if (!chosen) {
                        select(zones)
                    } else if (!isDefined(state.focused) || !zones.includes(state.focused)) {
                        state.focused = zones[0]
                    }
                    state.dragMoved = false
                    state.drag = {
                        edge, key, velocity, collapse: collapse ? zones : undefined,
                        at: {x, y}, again: chosen && !collapse && again, hit: zones[0],
                        origins: state.selection.map(zone => ({
                            zone, keyLow: zone.keyLow.getValue(), keyHigh: zone.keyHigh.getValue(),
                            velocityLow: zone.velocityLow.getValue(), velocityHigh: zone.velocityHigh.getValue(),
                            rootKey: zone.rootKey.getValue()
                        }))
                    }
                }
            })
            refresh.notify()
        }),
        Events.subscribe(map, "pointermove", (event: PointerEvent) => {
            const {x, y, width, height} = pointerOf(map, event)
            const key = SamplerZoneMap.keyAt(x, width)
            const velocity = SamplerZoneMap.velocityAt(y, height)
            readout.textContent = `${MidiKeys.toFullString(key)} / ${velocity}`
            const {drag, band, rect} = state
            if (isDefined(drag)) {
                const still = Math.abs(x - drag.at.x) <= ClickReach && Math.abs(y - drag.at.y) <= ClickReach
                if (!state.dragMoved && (still || (key === drag.key && velocity === drag.velocity))) {return}
                state.dragMoved = true
                edit(() => applyDrag(drag, key, velocity), false)
            } else if (isDefined(band)) {
                const next = {
                    keyLow: Math.min(band.key, key), keyHigh: Math.max(band.key, key),
                    velocityLow: Math.min(band.velocity, velocity), velocityHigh: Math.max(band.velocity, velocity)
                }
                if (isDefined(rect) && next.keyLow === rect.keyLow && next.keyHigh === rect.keyHigh
                    && next.velocityLow === rect.velocityLow && next.velocityHigh === rect.velocityHigh) {return}
                state.rect = next
                select(union(band.keep, SamplerZoneMap.within(mapState(), next)))
                refresh.notify()
            } else {
                map.style.cursor = SamplerZoneMap.hit(mapState(), x, y, width, height, EdgeReach).mapOr(({edge}) => Cursors[edge], "")
            }
        }),
        Events.subscribe(map, "pointerup", () => {
            const drag = state.drag
            if (isDefined(drag)) {
                if (state.dragMoved) {
                    context.mark()
                } else if (isDefined(drag.collapse)) {
                    select(drag.collapse)
                } else if (drag.again) {
                    const {width, height} = map.getBoundingClientRect()
                    const behind = SamplerZoneMap.behind(mapState(), drag.at.x, drag.at.y, width, height, drag.hit)
                    if (behind.length > 0) {select(behind)}
                }
                state.lastClick = state.dragMoved ? undefined : drag.at
            }
            state.drag = undefined
            state.band = undefined
            state.rect = undefined
            refresh.notify()
        }),
        Events.subscribe(map, "pointercancel", () => {
            if (isDefined(state.drag) && state.dragMoved) {context.revert()}
            state.drag = undefined
            state.band = undefined
            state.rect = undefined
            state.lastClick = undefined
            refresh.notify()
        }),
        Events.subscribe(map, "pointerleave", () => {readout.textContent = ""}),
        Events.subscribe(waveform, "pointerdown", (event: PointerEvent) => {
            if (!Events.isPrimaryButton(event)) {return}
            const marker = markerAt(event)
            if (!isDefined(marker)) {
                if (isDefined(state.focused)) {project.previewSample(state.focused.file)}
                return
            }
            waveform.setPointerCapture(event.pointerId)
            state.markerDrag = marker.field
            state.markerMoved = false
        }),
        Events.subscribe(waveform, "pointermove", (event: PointerEvent) => {
            const zone = state.focused
            const field = state.markerDrag
            if (!isDefined(field) || !isDefined(zone)) {
                waveform.style.cursor = isDefined(markerAt(event)) ? "ew-resize" : ""
                return
            }
            const frames = framesOf(zone)
            if (!isDefined(frames)) {return}
            const {x, width} = pointerOf(waveform, event)
            const {sampleStart, sampleEnd, loopStart, loopEnd} = zone
            const end = Math.min(sampleEnd.getValue(), frames.numFrames), loopTo = Math.min(loopEnd.getValue(), frames.numFrames)
            const start = Math.min(sampleStart.getValue(), end)
            const low = field === sampleEnd ? start : field === loopEnd ? clamp(loopStart.getValue(), start, end)
                : field === loopStart ? start : 0
            const high = field === sampleStart ? end : field === loopStart ? Math.min(loopTo, end)
                : field === loopEnd ? end : frames.numFrames
            const frame = clamp(Math.round(x / width * frames.numFrames), low, high)
            if (frame === field.getValue()) {return}
            state.markerMoved = true
            edit(() => field.setValue(frame), false)
        }),
        Events.subscribe(waveform, "pointerup", () => {
            if (isDefined(state.markerDrag) && state.markerMoved) {context.mark()}
            state.markerDrag = undefined
        }),
        Events.subscribe(waveform, "pointercancel", () => {
            if (isDefined(state.markerDrag) && state.markerMoved) {context.revert()}
            state.markerDrag = undefined
        }),
        Events.subscribe(keys, "pointerdown", (event: PointerEvent) => {
            keys.setPointerCapture(event.pointerId)
            play(event)
        }),
        Events.subscribe(keys, "pointermove", (event: PointerEvent) => {if (state.pressed !== -1) {play(event)}}),
        Events.subscribe(keys, "pointerup", release),
        Events.subscribe(keys, "pointercancel", release),
        {terminate: release},
        {terminate: () => project.stopPreview()},
        {terminate: () => state.groupScope?.terminate()}
    )
    update()
    const zoneTable = SamplerZoneTable.create(context, observe, {
        rows: tableRows,
        selection: () => state.selection,
        focused: () => state.focused,
        select: (zones, focus) => {
            select(zones, focus, false)
            refresh.notify()
        },
        toggle: zone => {
            const {selection} = state
            const kept = selection.includes(zone) ? selection.filter(other => other !== zone) : [...selection, zone]
            select(kept, selection.includes(zone) ? undefined : zone, false)
            refresh.notify()
        },
        remove: zone => {
            edit(() => SamplerZones.disable([zone]))
            state.tableZones = state.tableZones.filter(other => other !== zone)
            select(state.selection.filter(other => other !== zone), undefined, false)
            refresh.notify()
        },
        framesOf,
        nameOf: zone => fileNameOf(zone).replace(/\.[A-Za-z0-9]+$/, ""),
        uuidOf: zone => access.boxes.uuidOf(zone.box)
    })
    const act = (text: string, action: Exec, separatorBefore: boolean = false): PluginEditorContext.MenuEntry => ({
        label: text, separatorBefore, action: () => {
            edit(action)
            refresh.notify()
            takeFocus()
        }
    })
    const created = (make: Provider<ReadonlyArray<Zone>>): void => {
        const result: { zones: ReadonlyArray<Zone> } = {zones: Arrays.empty()}
        edit(() => {result.zones = make()})
        added(result.zones)
    }
    const menu = (): ReadonlyArray<PluginEditorContext.MenuEntry> => [
        {label: "Add Samples...", action: () => {browse()}},
        {label: "Record Sample...", action: () => {record()}},
        {
            label: "Record into Zone...", selectable: state.selection.length === 1,
            action: () => {
                const zone = state.selection.at(0)
                if (isDefined(zone)) {recordInto(zone)}
            }
        },
        {label: "Import SFZ / SF2...", action: () => {SamplerImporter.browse(context)}},
        {label: "Export SF2...", action: () => {SamplerExporter.save(context)}},
        {
            label: "Select All", separatorBefore: true, action: () => {
                select(shownZones().filter(zone => zone.enabled.getValue()))
                refresh.notify()
                takeFocus()
            }
        },
        act("Map by Name", () => SamplerZones.mapByName(access, state.selection), true),
        act("Spread Keys", () => SamplerZones.spreadKeys(state.selection)),
        act("Spread Velocity", () => SamplerZones.spreadVelocity(access, state.selection)),
        act("Crossfade", () => SamplerZones.crossfade(access, state.selection)),
        act("Root to Low", () => SamplerZones.rootToLow(state.selection)),
        {label: "Duplicate", separatorBefore: true, action: () => created(() => SamplerZones.duplicate(access, state.selection))},
        {
            label: "Move to Group",
            children: () => allGroups().map(group => act(group.label.getValue(), () => SamplerZones.moveToGroup(access, state.selection, group)))
        },
        act("Delete", () => SamplerZones.disable(state.selection)),
        act("Restore", () => state.selection.forEach(zone => zone.enabled.setValue(true))),
        act("Delete Unused Samples", () => {SamplerZones.cleanUp(access)}, true)
    ]
    const element: HTMLElement = (
        <div className={className}>
            <header>
                {factory.menuButton(<label><span>Sample Zones</span>{factory.icon("Dropdown")}</label>, menu,
                    {color: "shadow", activeColor: "gray"})}
                {presetName}
                {sampleCount}
                {selectionLabel}
            </header>
            <div className="device">
                <div className="stacks">{voice.stacks}</div>
                {SamplerModulationList.create(context, voice.highlight)}
            </div>
            {mapFrame}
            <div className="keys">{keys}</div>
            {zoneTable.element}
            <div className="side">
                <div className="list groups">
                    <h3><span>Groups</span><span>Zones</span><span>Stacks</span><span>Choke</span><span>Trigger</span><span/></h3>
                    {groupList}
                </div>
                <div className="list samples">
                    <h3>Samples</h3>
                    <div className="frame">{zoneList}</div>
                </div>
                {waveformFrame}
            </div>
        </div>
    )
    element.tabIndex = -1
    requestAnimationFrame(takeFocus)
    lifecycle.ownAll(
        ui.sampleDrop(element, mapFrame, dropped),
        Events.subscribe(element, "keydown", (event: KeyboardEvent) => {
            if (!Keyboard.isDelete(event) || state.selection.length === 0 || Events.isTextInput(document.activeElement)) {return}
            event.preventDefault()
            event.stopPropagation()
            edit(() => SamplerZones.disable(state.selection))
            select(Arrays.empty())
            refresh.notify()
        })
    )
    return element
}
