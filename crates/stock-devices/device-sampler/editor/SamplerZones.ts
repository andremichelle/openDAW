import {Arrays, clamp, int, isDefined, Optional} from "@opendaw/lib-std"
import type {Sample} from "@opendaw/studio-adapters"
import {SamplerBoxes} from "./SamplerBoxes"

type Access = SamplerBoxes.Access
type Zone = SamplerBoxes.Zone
type Group = SamplerBoxes.Group

// Creating, mapping and removing the sample zones of a Sampler. Everything edits boxes directly, the caller
// wraps it in one modification.
export namespace SamplerZones {
    export type Parsed = { readonly key: Optional<int>, readonly layer: Optional<int>, readonly robin: Optional<int> }

    const NoteOffsets: Readonly<Record<string, int>> = {c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11}
    const Dynamics: ReadonlyArray<string> = ["ppp", "pp", "p", "mp", "mf", "f", "ff", "fff"]
    const MinKey: int = 0
    const MaxKey: int = 127
    const MinVelocity: int = 1
    const MaxVelocity: int = 127
    const KeyFade: int = 2
    const VelocityFade: int = 8

    export const createGroup = (access: Pick<Access, "device" | "fields" | "boxes">, label: string): Group => {
        const index = SamplerBoxes.groups(access).reduce((highest, group) => Math.max(highest, group.index.getValue() + 1), 0)
        const created = SamplerBoxes.group(access, access.boxes.append(SamplerBoxes.GroupBox, SamplerBoxes.groupsField(access)))
        created.index.setValue(index)
        created.label.setValue(label)
        return created
    }

    // a zone of a sample (the uuid of its audio file) in `group`, after the others
    export const create = (access: Access, group: Group, file: string): Zone => {
        const created = SamplerBoxes.zone(access, access.boxes.append(SamplerBoxes.ZoneBox, SamplerBoxes.zonesField(access)))
        access.boxes.refer(created.group, group.zones)
        access.boxes.refer(created.file, file)
        return created
    }

    // a sample no zone uses any more goes with its last zone
    export const remove = ({boxes}: Pick<Access, "boxes">, zones: ReadonlyArray<Zone>): void => {
        const files = zones.map(zone => boxes.targetOf(zone.file))
        zones.forEach(zone => zone.box.delete())
        new Set(files).forEach(file => {
            if (isDefined(file)) {boxes.releaseSample(file)}
        })
    }

    export const disable = (zones: ReadonlyArray<Zone>): void =>
        zones.forEach(zone => zone.enabled.setValue(false))

    // removes every zone that was taken off the map, and with it the samples nothing else plays
    export const cleanUp = (access: Access): int => {
        const unused = SamplerBoxes.zones(access).filter(zone => !zone.enabled.getValue())
        remove(access, unused)
        return unused.length
    }

    const DrumKey: int = 36
    const MaxFrame: int = 0x7FFFFFFF
    const RobinCycle: int = 1

    const firstGroup = (access: Access): Optional<Group> => SamplerBoxes.groups(access).at(0)

    // New zones for the samples. A note in a name sets the key, others get a free key from `startKey` (C1) upwards.
    export const addSamples = (access: Access, group: Optional<Group>,
                               samples: ReadonlyArray<Sample>, startKey?: int): ReadonlyArray<Zone> => {
        if (samples.length === 0) {return Arrays.empty()}
        const target = group ?? firstGroup(access) ?? createGroup(access, "Group 1")
        const before = SamplerBoxes.zones(access).filter(zone => zone.enabled.getValue())
        const created = samples.map(sample => create(access, target, access.useSample(sample)))
        const fileNameOf = (zone: Zone): string => access.fileName(zone.file)
        const unnamed = created.filter(zone => !isDefined(parseName(fileNameOf(zone)).key))
        mapByName(access, created.filter(zone => !unnamed.includes(zone)))
        const inTarget = (zone: Zone): boolean => access.boxes.targetField(zone.group) === target.zones
        const numbered = created.some(zone => isDefined(parseName(fileNameOf(zone)).robin))
        if (numbered && !before.some(inTarget)) {target.roundRobin.setValue(RobinCycle)}
        if (created.length === 1 && before.length === 0 && !isDefined(startKey)) {return created}
        const whole = (zone: Zone): boolean => zone.keyLow.getValue() === MinKey && zone.keyHigh.getValue() === MaxKey
        const start = clamp(startKey ?? DrumKey, MinKey, MaxKey)
        // a lone sample on the whole keyboard becomes the first key of a kit
        const inGroup = before.filter(inTarget)
        const alone = inGroup.length === 1 && unnamed.length > 0 ? inGroup[0] : undefined
        if (isDefined(alone) && whole(alone) && !isDefined(parseName(fileNameOf(alone)).key)) {
            const key = isDefined(startKey) && start === DrumKey ? DrumKey + 1 : DrumKey
            alone.keyLow.setValue(key)
            alone.keyHigh.setValue(key)
            alone.rootKey.setValue(key)
        }
        const taken = new Set<int>()
        before.concat(created.filter(zone => !unnamed.includes(zone))).filter(zone => inTarget(zone) || !whole(zone))
            .forEach(zone => {
                for (let key = zone.keyLow.getValue(); key <= zone.keyHigh.getValue(); key++) {taken.add(key)}
            })
        if (isDefined(startKey)) {taken.delete(start)}
        const free = (): int => {
            for (let key = start; key <= MaxKey; key++) {if (!taken.has(key)) {return key}}
            for (let key = start - 1; key >= MinKey; key--) {if (!taken.has(key)) {return key}}
            return start
        }
        const keys = new Map<string, int>()
        // a key that was pointed at wins over the key the instrument already has
        const known = isDefined(startKey) ? [] : inGroup
        known.filter(zone => zone.keyLow.getValue() === zone.keyHigh.getValue() && !isDefined(parseName(fileNameOf(zone)).key))
            .forEach(zone => {
                const instrument = instrumentOf(fileNameOf(zone))
                if (!keys.has(instrument)) {keys.set(instrument, zone.keyLow.getValue())}
            })
        unnamed.forEach(zone => {
            const instrument = instrumentOf(fileNameOf(zone))
            const key = keys.get(instrument) ?? free()
            keys.set(instrument, key)
            taken.add(key)
            zone.keyLow.setValue(key)
            zone.keyHigh.setValue(key)
            zone.rootKey.setValue(key)
        })
        layersByName(access, unnamed)
        return created
    }

    // new zones on the keys and velocities of `like`
    export const addToStack = (access: Access, like: Zone, samples: ReadonlyArray<Sample>): ReadonlyArray<Zone> => {
        const group = SamplerBoxes.groupOf(access, like)
        if (!isDefined(group)) {return Arrays.empty()}
        const stack = SamplerBoxes.zones(access).filter(zone => sharesRange(access, zone, like))
        const last = stack.reduce((highest, zone) => Math.max(highest, zone.sequence.getValue()), 0)
        return samples.map((sample, index) => {
            const zone = create(access, group, access.useSample(sample))
            zone.keyLow.setValue(like.keyLow.getValue())
            zone.keyHigh.setValue(like.keyHigh.getValue())
            zone.keyFade.setValue(like.keyFade.getValue())
            zone.rootKey.setValue(like.rootKey.getValue())
            zone.velocityLow.setValue(like.velocityLow.getValue())
            zone.velocityHigh.setValue(like.velocityHigh.getValue())
            zone.velocityFade.setValue(like.velocityFade.getValue())
            zone.keyTrack.setValue(like.keyTrack.getValue())
            zone.sequence.setValue(clamp(last + index + 1, 1, 128))
            return zone
        })
    }

    // start, end and loop go back to the whole sample
    export const replaceSample = (access: Access, zones: ReadonlyArray<Zone>, sample: Sample): void => {
        const file = access.useSample(sample)
        const before = zones.map(zone => access.boxes.targetOf(zone.file))
        zones.forEach(zone => {
            access.boxes.refer(zone.file, file)
            zone.sampleStart.setValue(0)
            zone.sampleEnd.setValue(MaxFrame)
            zone.loopStart.setValue(0)
            zone.loopEnd.setValue(MaxFrame)
        })
        new Set(before).forEach(old => {
            if (isDefined(old)) {access.boxes.releaseSample(old)}
        })
    }

    export const reorder = (zones: ReadonlyArray<Zone>): void =>
        zones.forEach((zone, index) => zone.sequence.setValue(clamp(index + 1, 1, 128)))

    // the last group stays
    export const removeGroup = (access: Pick<Access, "device" | "fields" | "boxes">, group: Group): boolean => {
        if (SamplerBoxes.count(access, SamplerBoxes.groupsField(access)) < 2) {return false}
        remove(access, SamplerBoxes.zones(access).filter(zone => access.boxes.targetField(zone.group) === group.zones))
        group.box.delete()
        return true
    }

    export const sharesRange = (access: Pick<Access, "boxes">, zone: Zone, other: Zone): boolean =>
        SamplerBoxes.sameGroup(access, zone, other)
        && zone.keyLow.getValue() === other.keyLow.getValue() && zone.keyHigh.getValue() === other.keyHigh.getValue()
        && zone.velocityLow.getValue() === other.velocityLow.getValue()
        && zone.velocityHigh.getValue() === other.velocityHigh.getValue()

    // Reads what a file name says about its sample. Notes are scientific pitch, C4 is key 60, as sample
    // libraries write them. A dynamic is `pp` to `fff` or a numbered layer (`v3`, `vl3`), a round robin `rr2`.
    export const parseName = (name: string): Parsed => {
        const stem = name.replace(/\.[A-Za-z0-9]+$/, "")
        const note = /(?:^|[_\-\s.])([A-Ga-g])([#sb]?)(-?\d)(?=$|[_\-\s.])/.exec(stem)
        // the last one counts: a name may start with a letter that reads like a dynamic ("P_C4_ff")
        const dynamic = Array.from(stem.matchAll(/(?:^|[_\-\s.])(ppp|pp|p|mp|mf|ff|fff|f)(?=$|[_\-\s.])/gi)).at(-1)
        const layer = /(?:^|[_\-\s.])vl?(\d+)(?=$|[_\-\s.])/i.exec(stem)
        const robin = /(?:^|[_\-\s.])rr(\d+)(?=$|[_\-\s.])/i.exec(stem)
        const key = isDefined(note)
            ? NoteOffsets[note[1].toLowerCase()] + (note[2] === "b" ? -1 : note[2] === "" ? 0 : 1) + (parseInt(note[3]) + 1) * 12
            : undefined
        return {
            key: isDefined(key) && key >= MinKey && key <= MaxKey ? key : undefined,
            layer: isDefined(layer) ? parseInt(layer[1]) : isDefined(dynamic) ? Dynamics.indexOf(dynamic[1].toLowerCase()) : undefined,
            robin: isDefined(robin) ? parseInt(robin[1]) : undefined
        }
    }

    // Maps zones from their file names: the note becomes root and key, dynamics become velocity layers, round
    // robin numbers the sequence. Then the keys are spread, so no key between two samples stays empty.
    export const mapByName = (access: Pick<Access, "fileName">, zones: ReadonlyArray<Zone>): void => {
        zones.forEach(zone => {
            const {key} = parseName(access.fileName(zone.file))
            if (!isDefined(key)) {return}
            zone.rootKey.setValue(key)
            zone.keyLow.setValue(key)
            zone.keyHigh.setValue(key)
        })
        layersByName(access, zones)
        spreadKeys(zones)
    }

    // a file name without its dynamic and round robin: "Snare_v2_rr1.wav" and "Snare v1" are one instrument
    const instrumentOf = (name: string): string => name.replace(/\.[A-Za-z0-9]+$/, "")
        .replace(/(^|[_\-\s.])(ppp|pp|p|mp|mf|ff|fff|f|vl?\d+|rr\d+)(?=$|[_\-\s.])/gi, "$1")
        .replace(/[_\-\s.]+/g, " ").trim().toLowerCase()

    const layersByName = (access: Pick<Access, "fileName">, zones: ReadonlyArray<Zone>): void => {
        const parsed = zones.map(zone => ({zone, ...parseName(access.fileName(zone.file))}))
        parsed.forEach(({zone, robin}) => {
            if (isDefined(robin)) {zone.sequence.setValue(clamp(robin, 1, 128))}
        })
        const layered = parsed.filter(({layer}) => isDefined(layer))
        const keys = new Set(layered.map(({zone}) => zone.keyLow.getValue()))
        keys.forEach(key => {
            const column = layered.filter(({zone}) => zone.keyLow.getValue() === key)
            const layers = Arrays.removeDuplicates(column.map(({layer}) => layer ?? 0)).sort((low, high) => low - high)
            column.forEach(({zone, layer}) => {
                const [low, high] = layerRange(layers.indexOf(layer ?? 0), layers.length)
                zone.velocityLow.setValue(low)
                zone.velocityHigh.setValue(high)
            })
        })
    }

    const layerRange = (index: int, count: int): [int, int] => [
        index === 0 ? MinVelocity : Math.round(index * MaxVelocity / count) + 1,
        Math.round((index + 1) * MaxVelocity / count)
    ]

    // each zone reaches halfway to the neighbouring roots
    export const spreadKeys = (zones: ReadonlyArray<Zone>): void => {
        const roots = Arrays.removeDuplicates(zones.map(zone => zone.rootKey.getValue())).sort((low, high) => low - high)
        zones.forEach(zone => {
            const root = zone.rootKey.getValue()
            const index = roots.indexOf(root)
            if (index > 0) {zone.keyLow.setValue(Math.floor((roots[index - 1] + root) / 2) + 1)}
            if (index < roots.length - 1) {zone.keyHigh.setValue(Math.floor((root + roots[index + 1]) / 2))}
        })
    }

    // the layers on the same keys of a group share the velocity range evenly
    export const spreadVelocity = ({boxes}: Pick<Access, "boxes">, zones: ReadonlyArray<Zone>): void => {
        const columnOf = (zone: Zone): string =>
            `${boxes.targetOf(zone.group) ?? ""}/${zone.keyLow.getValue()}/${zone.keyHigh.getValue()}`
        const columns = new Map<string, Array<Zone>>()
        zones.forEach(zone => columns.set(columnOf(zone), [...columns.get(columnOf(zone)) ?? [], zone]))
        columns.forEach(column => {
            const layers = Arrays.removeDuplicates(column.map(zone => zone.velocityLow.getValue())).sort((low, high) => low - high)
            const targets = column.map(zone => layerRange(layers.indexOf(zone.velocityLow.getValue()), layers.length))
            column.forEach((zone, index) => {
                zone.velocityLow.setValue(targets[index][0])
                zone.velocityHigh.setValue(targets[index][1])
            })
        })
    }

    // neighbours among the zones reach into each other and fade over the overlap
    export const crossfade = (access: Pick<Access, "boxes">, zones: ReadonlyArray<Zone>): void => {
        const sameGroup = (zone: Zone, other: Zone): boolean => SamplerBoxes.sameGroup(access, zone, other)
        const changes = zones.map(zone => {
            const [keyLow, keyHigh] = [zone.keyLow.getValue(), zone.keyHigh.getValue()]
            const [velocityLow, velocityHigh] = [zone.velocityLow.getValue(), zone.velocityHigh.getValue()]
            const beside = zones.filter(other => other !== zone && sameGroup(zone, other)
                && other.velocityLow.getValue() <= velocityHigh && other.velocityHigh.getValue() >= velocityLow)
            const stacked = zones.filter(other => other !== zone && sameGroup(zone, other)
                && other.keyLow.getValue() <= keyHigh && other.keyHigh.getValue() >= keyLow)
            const keysUntouched = zone.keyFade.getValue() === 0
            const velocitiesUntouched = zone.velocityFade.getValue() === 0
            return {
                zone,
                keyLow: keysUntouched && beside.some(other => other.keyHigh.getValue() === keyLow - 1) ? keyLow - 1 : keyLow,
                keyHigh: keysUntouched && beside.some(other => other.keyLow.getValue() === keyHigh + 1) ? keyHigh + 1 : keyHigh,
                velocityLow: velocitiesUntouched && stacked.some(other => other.velocityHigh.getValue() === velocityLow - 1)
                    ? velocityLow - VelocityFade / 2 : velocityLow,
                velocityHigh: velocitiesUntouched && stacked.some(other => other.velocityLow.getValue() === velocityHigh + 1)
                    ? velocityHigh + VelocityFade / 2 : velocityHigh
            }
        })
        changes.forEach(({zone, keyLow, keyHigh, velocityLow, velocityHigh}) => {
            if (keyLow !== zone.keyLow.getValue() || keyHigh !== zone.keyHigh.getValue()) {zone.keyFade.setValue(KeyFade)}
            if (velocityLow !== zone.velocityLow.getValue() || velocityHigh !== zone.velocityHigh.getValue()) {
                zone.velocityFade.setValue(VelocityFade)
            }
            zone.keyLow.setValue(clamp(keyLow, MinKey, MaxKey))
            zone.keyHigh.setValue(clamp(keyHigh, MinKey, MaxKey))
            zone.velocityLow.setValue(clamp(velocityLow, MinVelocity, MaxVelocity))
            zone.velocityHigh.setValue(clamp(velocityHigh, MinVelocity, MaxVelocity))
        })
    }

    export const rootToLow = (zones: ReadonlyArray<Zone>): void =>
        zones.forEach(zone => zone.rootKey.setValue(zone.keyLow.getValue()))

    // copies each zone onto the same keys as a further round robin
    export const duplicate = (access: Access, zones: ReadonlyArray<Zone>): ReadonlyArray<Zone> => {
        const all = SamplerBoxes.zones(access)
        const copies: Array<Zone> = []
        return zones.map(zone => {
            const robins = all.concat(copies).filter(other => sharesRange(access, zone, other)).length
            const copy = SamplerBoxes.zone(access, access.boxes.append(SamplerBoxes.ZoneBox, SamplerBoxes.zonesField(access)))
            const group = access.boxes.targetField(zone.group)
            if (isDefined(group)) {access.boxes.refer(copy.group, group)}
            const file = access.boxes.targetOf(zone.file)
            if (isDefined(file)) {access.boxes.refer(copy.file, file)}
            copy.enabled.setValue(zone.enabled.getValue())
            const numbers = ["keyLow", "keyHigh", "keyFade", "rootKey", "velocityLow", "velocityHigh", "velocityFade",
                "transpose", "tune", "keyTrack", "gain", "panning"] as const
            numbers.forEach(name => copy[name].setValue(zone[name].getValue()))
            copy.sequence.setValue(clamp(robins + 1, 1, 128))
            copy.reverse.setValue(zone.reverse.getValue())
            copy.oneShot.setValue(zone.oneShot.getValue())
            const playback = ["sampleStart", "sampleEnd", "loopMode", "loopStart", "loopEnd", "loopFade"] as const
            playback.forEach(name => copy[name].setValue(zone[name].getValue()))
            copy.loopAlternate.setValue(zone.loopAlternate.getValue())
            copies.push(copy)
            return copy
        })
    }

    export const moveToGroup = ({boxes}: Pick<Access, "boxes">, zones: ReadonlyArray<Zone>, group: Group): void =>
        zones.forEach(zone => boxes.refer(zone.group, group.zones))
}
