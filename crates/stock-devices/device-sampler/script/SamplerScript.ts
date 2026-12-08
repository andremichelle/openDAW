import {isDefined, isNotNull, panic} from "@opendaw/lib-std"
import type {PluginEditorContext, PluginScriptContext} from "@opendaw/studio-adapters"
import {SamplerBoxes} from "../editor/SamplerBoxes"
import {SamplerZones} from "../editor/SamplerZones"

const ZoneFields = ["enabled", "keyLow", "keyHigh", "keyFade", "rootKey", "velocityLow", "velocityHigh", "velocityFade", "transpose",
    "tune", "keyTrack", "gain", "panning", "sequence", "reverse", "oneShot", "sampleStart", "sampleEnd", "loopMode", "loopStart",
    "loopEnd", "loopFade", "loopAlternate"] as const
const LfoFields = ["shape", "rate", "delay", "fade", "sync", "restart"] as const
// the group boxes of every Sampler's group facades, so a group of another Sampler is recognised
const facades = new WeakMap<object, PluginEditorContext.Box>()

// Sampler's script API (script.d.ts): the filter, the LFOs, the groups, zones and modulation slots
export default (context: PluginScriptContext, facade: object): void => {
    const {box: device} = context
    const access = {device, fields: context.fields, boxes: context.boxes}
    const byName = (owner: PluginEditorContext.Box, names: ReadonlyArray<string>, prefix: string = "") =>
        Object.fromEntries(names.map(name => [name, context.field(owner, `${prefix}${name}`)]))
    const groupOf = (box: PluginEditorContext.Box): object => context.cached(box, () => {
        const target = {}
        context.bind(target, byName(box, ["label", "roundRobin", "choke", "trigger"]))
        Object.defineProperties(target, {
            zones: {
                enumerable: true,
                get: () => context.collect(box.field("zones").unwrap("zones")).map(zoneOf)
            },
            remove: {
                value: () => context.edit(() => {
                    if (!SamplerZones.removeGroup(access, SamplerBoxes.group(access, box))) {
                        return panic("The last group of a Sampler cannot be removed")
                    }
                })
            }
        })
        facades.set(target, box)
        return target
    })
    const groupBoxOf = (zone: PluginEditorContext.Box, group: unknown): PluginEditorContext.Box => {
        const box = typeof group === "object" && isNotNull(group) ? facades.get(group) : undefined
        if (!isDefined(box)) {return panic(new TypeError("group: expected a SamplerGroup"))}
        const sameSampler = access.boxes.targetOf(SamplerBoxes.group(access, box).device)
            === access.boxes.targetOf(SamplerBoxes.zone(access, zone).device)
        return sameSampler ? box : panic("group: belongs to another Sampler")
    }
    const zoneOf = (box: PluginEditorContext.Box): object => context.cached(box, () => {
        const target = {}
        context.bind(target, byName(box, ZoneFields))
        const zone = () => SamplerBoxes.zone(access, box)
        Object.defineProperties(target, {
            sample: {
                enumerable: true,
                get: () => context.readSample(box, "file") ?? panic("zone has no file"),
                set: (sample: unknown) => context.writeSample(box, "file", sample)
            },
            group: {
                enumerable: true,
                get: () => groupOf(SamplerBoxes.groupOf(access, zone())?.box ?? panic("zone has no group")),
                set: (group: unknown) => context.edit(() => access.boxes.refer(zone().group, SamplerBoxes.group(access, groupBoxOf(box, group)).zones))
            },
            remove: {value: () => context.edit(() => SamplerZones.remove(access, [zone()]))}
        })
        return target
    })
    const modulationOf = (box: PluginEditorContext.Box): object => context.cached(box, () => {
        const target = {}
        context.bind(target, byName(box, ["source", "target", "amount"]))
        Object.defineProperty(target, "remove", {value: () => context.edit(() => box.delete())})
        return target
    })
    const lfo = (name: string) => byName(device, LfoFields, `${name}.`)
    context.bind(facade, {
        filter: {type: context.field(device, "filterType"), cutoff: context.field(device, "cutoff"), resonance: context.field(device, "resonance")},
        lfos: [lfo("lfoA"), lfo("lfoB")]
    })
    Object.defineProperties(facade, {
        groups: {enumerable: true, get: () => SamplerBoxes.groups(access).map(({box}) => groupOf(box))},
        zones: {enumerable: true, get: () => SamplerBoxes.zones(access).map(({box}) => zoneOf(box))},
        modulations: {enumerable: true, get: () => SamplerBoxes.modulations(access).map(({box}) => modulationOf(box))},
        addGroup: {
            value: (props?: unknown): object => context.edit(() => {
                const label = `Group ${SamplerBoxes.groups(access).length + 1}`
                return context.apply(groupOf(SamplerZones.createGroup(access, label).box), props)
            })
        },
        addZone: {
            value: (sample: unknown, props?: unknown): object => context.edit(() => {
                const group = SamplerBoxes.groups(access).at(0) ?? SamplerZones.createGroup(access, "Group 1")
                const zone = SamplerBoxes.zone(access, context.append(SamplerBoxes.ZoneBox, SamplerBoxes.zonesField(access)))
                access.boxes.refer(zone.group, group.zones)
                context.writeSample(zone.box, "file", sample)
                return context.apply(zoneOf(zone.box), props)
            })
        },
        addModulation: {
            value: (source: unknown, target: unknown, amount: unknown): object => context.edit(() => {
                const index = SamplerBoxes.modulations(access).reduce((highest, slot) => Math.max(highest, slot.index.getValue() + 1), 0)
                const created = context.append(SamplerBoxes.ModulationBox, SamplerBoxes.modulationsField(access))
                SamplerBoxes.modulation(access, created).index.setValue(index)
                return context.apply(modulationOf(created), {source, target, amount})
            })
        }
    })
}
