import {int, isDefined, Notifier, Observer, Option, Subscription, tryCatch, unitValue, UUID} from "@opendaw/lib-std"
import {Address, Box} from "@opendaw/lib-box"
import {AudioUnitType} from "@opendaw/studio-enums"
import {CubedDeviceBox, VaporisateurDeviceBox} from "@opendaw/studio-boxes"
import {ClassicWaveform} from "@opendaw/lib-dsp"
import {AudioUnitBoxAdapter, AutomatableParameterFieldAdapter, BoxAdapter} from "@opendaw/studio-adapters"
import type {Project} from "../project"
import type {MIDIMapping} from "./MIDIMapping"
import {BoxRoute} from "./BoxRoute"

/**
 * MIDI mappings shared by all projects. A target is described without project specific ids: the track by its
 * instrument name, wave shape and position, the setting by its place on that track. The track is looked up in
 * whatever project is open, by name first, then by wave shape (closest position), then by position alone.
 */
export namespace GlobalMIDIMappings {
    // "nested" is anything further down (send, drum pad, layer, ...), "project" is not on a track at all
    export type Device = "channelstrip" | "instrument" | "audio-effect" | "midi-effect" | "nested" | "project"

    export type Slot = {
        unit: AudioUnitType
        position: int // among the audio units of the same type, in mixer order
        name: string // instrument name
        wave: string // instrument type and wave shape, empty for instruments without one
        device: Device
        deviceIndex: int // position in the effect chain, zero otherwise
        boxName: string // the device type, a different device at the same position is left alone
        fieldKeys: ReadonlyArray<int>
        route?: ReadonlyArray<BoxRoute.Step> // only for nested and project
        root?: BoxRoute.Step // only for project
    }

    /** A mapping like any other, plus what finds its target in another project */
    export type Entry = MIDIMapping & {
        slot: Slot
        parameter: string // display only
    }

    export type Match = "name" | "wave" | "position"

    export type Resolved = {
        unit?: AudioUnitBoxAdapter // none for a setting of the project as a whole
        match: Match
        adapter: AutomatableParameterFieldAdapter
    }

    const StorageKey = "opendaw.global-midi-mappings"
    // the settings a project has switched the global mappings off for
    const OffStorageKey = "opendaw.global-midi-mappings.off"
    const notifier = new Notifier<void>()
    let cache: Option<{text: string, entries: ReadonlyArray<Entry>}> = Option.None

    /** Identifies the track a slot is looking for */
    export const trackIdOf = ({unit, position, name, wave}: Slot): string =>
        JSON.stringify([unit, position, name, wave])

    const settingOf = ({device, deviceIndex, boxName, fieldKeys, root, route}: Slot): string =>
        `${device}/${deviceIndex}/${boxName}/${fieldKeys.join(".")}/${JSON.stringify([root ?? null, route ?? []])}`

    export const idOf = (slot: Slot): string => `${trackIdOf(slot)}/${settingOf(slot)}`

    const isEntry = (value: any): value is Entry =>
        isDefined(value) && isDefined(value.slot) && Array.isArray(value.slot.fieldKeys)
        && typeof value.controlId === "number" && typeof value.channel === "number"

    const readText = (): string => {
        const {status, value} = tryCatch(() => globalThis.localStorage?.getItem(StorageKey))
        return status === "success" && typeof value === "string" ? value : "[]"
    }

    export const list = (): ReadonlyArray<Entry> => {
        const text = readText()
        if (cache.mapOr(cached => cached.text === text, false)) {return cache.unwrap().entries}
        const {status, value} = tryCatch((): unknown => JSON.parse(text))
        const entries = status === "success" && Array.isArray(value)
            // mappings saved before the device id was kept
            ? value.filter(isEntry).map(entry => ({...entry, deviceId: entry.deviceId ?? entry.filterDeviceId}))
            : []
        cache = Option.wrap({text, entries})
        return entries
    }

    const store = (entries: ReadonlyArray<Entry>): void => {
        globalThis.localStorage.setItem(StorageKey, JSON.stringify(entries))
        notifier.notify()
    }

    export const subscribe = (observer: Observer<void>): Subscription => notifier.subscribe(observer)

    const sameSetting = (a: Slot, b: Slot): boolean =>
        a.unit === b.unit && a.name === b.name && a.device === b.device && a.deviceIndex === b.deviceIndex
        && settingOf(a) === settingOf(b)

    /** Global mappings of this very setting. The position only matters for tracks sharing their name. */
    export const entriesOf = (project: Project, slot: Slot): ReadonlyArray<Entry> => {
        const shared = unitsOfType(project, slot.unit).filter(unit => unit.label === slot.name).length > 1
        return list().filter(entry => sameSetting(entry.slot, slot)
            && (entry.slot.position === slot.position || (slot.name !== "" && !shared)))
    }

    const projectId = (project: Project): string => UUID.toString(project.rootBox.address.uuid)

    const readOff = (): Record<string, ReadonlyArray<string>> => {
        const {status, value} = tryCatch((): unknown =>
            JSON.parse(globalThis.localStorage?.getItem(OffStorageKey) ?? "{}"))
        return status === "success" && typeof value === "object" && value !== null
            ? value as Record<string, ReadonlyArray<string>> : {}
    }

    export const isOff = (project: Project, address: Address): boolean =>
        readOff()[projectId(project)]?.includes(address.toString()) === true

    /** Switches the global mappings of one setting off or on again, for this project only */
    export const setOff = (project: Project, address: Address, off: boolean): void => {
        if (isOff(project, address) === off) {return}
        const all = readOff()
        const id = projectId(project)
        const others = (all[id] ?? []).filter(other => other !== address.toString())
        globalThis.localStorage.setItem(OffStorageKey,
            JSON.stringify({...all, [id]: off ? [...others, address.toString()] : others}))
        notifier.notify()
    }

    /** Replaces the global mappings of the same setting in this project */
    export const save = (project: Project, entry: Entry): void => {
        const replaced = entriesOf(project, entry.slot)
        store([...list().filter(other => !replaced.includes(other)), entry])
        resolve(project, entry.slot).ifSome(({adapter}) => setOff(project, adapter.address, false))
    }

    /** Replaces any global mapping of the same target */
    export const put = (entry: Entry): void =>
        store([...list().filter(other => idOf(other.slot) !== idOf(entry.slot)), entry])

    export const remove = (slot: Slot): void => store(list().filter(other => idOf(other.slot) !== idOf(slot)))

    export const unitsOfType = (project: Project, type: AudioUnitType): ReadonlyArray<AudioUnitBoxAdapter> =>
        project.rootBoxAdapter.audioUnits.adapters().filter(unit => unit.type === type)

    /** The wave shape of the instrument, for Vaporisateur the one of its first oscillator */
    export const waveOf = (unit: AudioUnitBoxAdapter): string => unit.inputAdapter.mapOr(({box}) => {
        if (box instanceof VaporisateurDeviceBox) {
            return `Vaporisateur ${ClassicWaveform[box.oscillators.fields()[0].waveform.getValue()]}`
        }
        if (box instanceof CubedDeviceBox) {
            return `Cubed ${box.waveform.getValue() === 0 ? "saw" : "square"}`
        }
        return ""
    }, "")

    /** Tracks the slot may refer to, best match first. Several equal matches are ordered by distance. */
    const candidates = (project: Project, slot: Slot) => {
        const byDistance = unitsOfType(project, slot.unit)
            .map((unit, position) => ({unit, distance: Math.abs(position - slot.position)}))
            .sort((a, b) => a.distance - b.distance)
        const withMatch = (match: Match, accept: (entry: {unit: AudioUnitBoxAdapter, distance: int}) => boolean) =>
            byDistance.filter(accept).map(({unit}) => ({unit, match}))
        return [
            ...withMatch("name", ({unit}) => slot.name !== "" && unit.label === slot.name),
            ...withMatch("wave", ({unit}) => slot.wave !== "" && waveOf(unit) === slot.wave),
            ...withMatch("position", ({distance}) => distance === 0)
        ]
    }

    const devicesOf = (unit: AudioUnitBoxAdapter, device: Device): ReadonlyArray<Box> => {
        switch (device) {
            case "channelstrip":
                return [unit.box]
            case "instrument":
                return unit.inputAdapter.mapOr(input => [input.box], [])
            case "audio-effect":
                return unit.audioEffects.mapOr(effects => effects.adapters().map(effect => effect.box), [])
            case "midi-effect":
                return unit.midiEffects.mapOr(effects => effects.adapters().map(effect => effect.box), [])
            case "nested":
            case "project":
                return [] // found by their route
        }
    }

    export const slotOf = (project: Project, adapter: AutomatableParameterFieldAdapter): Option<Slot> => {
        const box = adapter.field.box
        const boxName = box.name
        const fieldKeys = Array.from(adapter.address.fieldKeys)
        const {unit: unitBox, root, steps} = BoxRoute.of(box)
        if (unitBox.isEmpty()) {
            return Option.wrap<Slot>({
                unit: AudioUnitType.Output, position: 0, name: "", wave: "", device: "project", deviceIndex: 0,
                boxName, fieldKeys, root: root.unwrap(), route: steps
            })
        }
        const units = project.rootBoxAdapter.audioUnits.adapters()
        const unit = units.find(other => other.box === unitBox.unwrap())
        if (!isDefined(unit)) {return Option.None}
        const track = {
            unit: unit.type, position: unitsOfType(project, unit.type).indexOf(unit),
            name: unit.label, wave: waveOf(unit)
        }
        const devices: ReadonlyArray<Device> = ["channelstrip", "instrument", "audio-effect", "midi-effect"]
        for (const device of devices) {
            const deviceIndex = devicesOf(unit, device).findIndex(other => other === box)
            if (deviceIndex !== -1) {
                return Option.wrap<Slot>({...track, device, deviceIndex, boxName, fieldKeys})
            }
        }
        return Option.wrap<Slot>({...track, device: "nested", deviceIndex: 0, boxName, fieldKeys, route: steps})
    }

    const adapterOf = (project: Project, box: Box, slot: Slot): Option<AutomatableParameterFieldAdapter> => {
        if (box.name !== slot.boxName) {return Option.None}
        // parameters register when their box's adapter is created, which may not have happened yet
        project.boxAdapters.adapterFor(box, (_adapter: unknown): _adapter is BoxAdapter => true)
        return project.parameterFieldAdapters.opt(Address.compose(box.address.uuid, ...slot.fieldKeys))
    }

    const boxOf = (unit: AudioUnitBoxAdapter, slot: Slot): Option<Box> => slot.device === "nested"
        ? BoxRoute.follow(unit.box, slot.route ?? [])
        : Option.wrap(devicesOf(unit, slot.device).at(slot.deviceIndex))

    /**
     * The first matching track having the setting the slot asks for.
     * A preferred track is taken first, even if it stopped matching, f.e. because its wave shape has been turned.
     */
    export const resolve = (project: Project, slot: Slot, preferred?: AudioUnitBoxAdapter): Option<Resolved> => {
        if (slot.device === "project") {
            if (!isDefined(slot.root)) {return Option.None}
            return BoxRoute.followFromProject(project.boxGraph.boxes(), slot.root, slot.route ?? [])
                .flatMap(box => adapterOf(project, box, slot))
                .map(adapter => ({match: "position" as Match, adapter}))
        }
        const matching = candidates(project, slot)
        const ordered = isDefined(preferred)
            ? [{unit: preferred, match: matching.find(({unit}) => unit === preferred)?.match ?? "wave"}, ...matching]
            : matching
        for (const {unit, match} of ordered) {
            const adapter = boxOf(unit, slot).flatMap(box => adapterOf(project, box, slot))
            if (adapter.nonEmpty()) {return Option.wrap<Resolved>({unit, match, adapter: adapter.unwrap()})}
        }
        return Option.None
    }
}
