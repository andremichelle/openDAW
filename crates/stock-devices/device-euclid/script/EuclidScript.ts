import {panic, UUID} from "@opendaw/lib-std"
import type {SchemaBox} from "@opendaw/lib-box"
import type {PluginScriptContext} from "@opendaw/studio-adapters"

const Patterns = "abcdefgh"
const MaxLanes = 127
const RhythmFields = ["steps", "pulses", "rotate", "rate", "accents", "accentRotate", "bursts", "burstRotate", "repeats",
    "fade", "mute", "solo"]

// Euclid's script API (script.d.ts): the lanes in list order, each with its rhythm in every pattern, and addLane
export default (context: PluginScriptContext, facade: object): void => {
    const lanes = context.box.field("lanes").unwrap("lanes")
    const fieldsOf = (lane: SchemaBox, names: ReadonlyArray<string>, suffix: string = "") =>
        Object.fromEntries(names.map(name => [name, context.field(lane, `${name}${suffix}`)]))
    const laneOf = (lane: SchemaBox): object => context.cached(lane, () => {
        const target = {}
        context.bind(target, fieldsOf(lane, ["note", "velocity", "chance", "gate"]))
        const rhythms = Array.from(Patterns, pattern => {
            const rhythm = {}
            context.bind(rhythm, fieldsOf(lane, RhythmFields, pattern.toUpperCase()))
            return rhythm
        })
        Object.defineProperty(target, "rhythms", {enumerable: true, value: Object.freeze(rhythms)})
        Object.defineProperty(target, "uuid", {get: () => UUID.toString(lane.address.uuid)})
        Object.defineProperty(target, "remove", {value: () => context.edit(() => context.remove(lane))})
        return target
    })
    Object.defineProperty(facade, "lanes", {get: () => context.collect(lanes).map(laneOf)})
    Object.defineProperty(facade, "addLane", {
        value: (props?: unknown): object => {
            if (context.collect(lanes).length >= MaxLanes) {return panic(new RangeError(`at most ${MaxLanes} lanes`))}
            return context.edit(() => context.apply(laneOf(context.append("EuclidLaneBox", lanes,
                lane => context.field(lane, "note").setValue(60))), props))
        }
    })
}
