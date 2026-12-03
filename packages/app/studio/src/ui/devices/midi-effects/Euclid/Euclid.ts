import {asInstanceOf, int, panic, UUID} from "@opendaw/lib-std"
import {Pointers} from "@opendaw/studio-enums"
import {
    ArrayField,
    BooleanField,
    BoxGraph,
    DeviceFields,
    EffectDeviceSchemaBox,
    Field,
    Float32Field,
    Int32Field,
    PointerField,
    SchemaBox,
    SchemaRegistry,
    SchemaObjectField
} from "@opendaw/lib-box"

// What the studio's Euclid editor reads from Euclid's boxes, by field name (plans/opendaw-plugin-euclid.md, step 4).
// The editor moves into the plugin in step 6.
export namespace Euclid {
    export const Patterns = 8
    export const Off = -1
    export const MaxLanes = 127
    export const MaxSteps = 32
    export const MinRepeats = 2
    export const MaxRepeats = 8
    export const MaxLength = 128
    // WASM CONTRACT: the broadcast of the active and the waiting pattern (device-euclid STATE)
    export const StateKey = 0xFFF
    export const NoPattern = -2
    export const LaneBox = "EuclidLaneBox"
    // the note values of a lane's rate: 1/4, 1/8, 1/16, 1/32, each straight, triplet, dotted
    export const Values: ReadonlyArray<string> = ["1/4", "1/8", "1/16", "1/32"]
        .flatMap(name => [name, `${name}T`, `${name}.`])
    export const ValueQuarters: ReadonlyArray<number> = [1, 0.5, 0.25, 0.125]
        .flatMap(quarters => [quarters, quarters * 2.0 / 3.0, quarters * 1.5])
    export const GlobalRates: ReadonlyArray<string> = ["÷4", "÷2", "×1", "×2", "×4"]
    export const GlobalFactors: ReadonlyArray<number> = [0.25, 0.5, 1, 2, 4]
    export const Gates: ReadonlyArray<string> = ["Step", "Next hit"]

    const field = DeviceFields.typed

    const isGroove = (pointer: PointerField): pointer is PointerField<Pointers.Groove> => pointer.pointerType === Pointers.Groove

    // the device's own fields
    export type Device = {
        readonly box: EffectDeviceSchemaBox
        readonly pattern: Int32Field, readonly length: Int32Field, readonly rate: Int32Field, readonly seed: Int32Field
        readonly lanes: Field
        readonly grooves: ReadonlyArray<PointerField<Pointers.Groove>>
    }

    export const deviceOf = (box: EffectDeviceSchemaBox): Device => ({
        box,
        pattern: field(box, "pattern", Int32Field), length: field(box, "length", Int32Field),
        rate: field(box, "rate", Int32Field), seed: field(box, "seed", Int32Field),
        lanes: box.field("lanes").unwrap("lanes"),
        grooves: field(box, "patterns", ArrayField).fields()
            .map(pattern => asInstanceOf(asInstanceOf(pattern, SchemaObjectField).field("groove").unwrap("groove"), PointerField))
            .map(pointer => isGroove(pointer) ? pointer : panic("a pattern's groove points at no groove"))
    })

    // a lane's fields besides its rhythms
    export type Lane = {
        readonly index: Int32Field, readonly note: Int32Field, readonly velocity: Float32Field, readonly chance: Float32Field
        readonly gate: Int32Field
    }

    export const laneOf = (box: SchemaBox): Lane => ({
        index: field(box, "index", Int32Field), note: field(box, "note", Int32Field),
        velocity: field(box, "velocity", Float32Field), chance: field(box, "chance", Float32Field), gate: field(box, "gate", Int32Field)
    })

    // the fields of a lane's rhythm in one pattern
    export type Rhythm = {
        readonly steps: Int32Field, readonly pulses: Int32Field, readonly rotate: Int32Field, readonly rate: Int32Field
        readonly accents: Int32Field, readonly accentRotate: Int32Field
        readonly bursts: Int32Field, readonly burstRotate: Int32Field, readonly repeats: Int32Field, readonly fade: Float32Field
        readonly mute: BooleanField, readonly solo: BooleanField
    }

    // keys 10 + pattern * 10 + entry in the order of the lane box, mute 90 + pattern, solo 100 + pattern
    export const rhythmOf = (lane: SchemaBox, pattern: int): Rhythm => {
        const record = lane.record()
        const int = (entry: int): Int32Field => asInstanceOf(record[String(10 + pattern * 10 + entry)], Int32Field)
        return {
            steps: int(0), pulses: int(1), rotate: int(2), rate: int(3), accents: int(4), accentRotate: int(5),
            bursts: int(6), burstRotate: int(7), repeats: int(8),
            fade: asInstanceOf(record[String(10 + pattern * 10 + 9)], Float32Field),
            mute: asInstanceOf(record[String(90 + pattern)], BooleanField),
            solo: asInstanceOf(record[String(100 + pattern)], BooleanField)
        }
    }

    export const lanesOf = (device: EffectDeviceSchemaBox): ReadonlyArray<SchemaBox> =>
        deviceOf(device).lanes.pointerHub.incoming()
            .map(({box}) => asInstanceOf(box, SchemaBox))
            .sort((a, b) => laneOf(a).index.getValue() - laneOf(b).index.getValue())

    export const createLane = (boxGraph: BoxGraph, device: EffectDeviceSchemaBox, note: int): SchemaBox => {
        const at = lanesOf(device).length
        return asInstanceOf(SchemaRegistry.create(boxGraph, LaneBox, UUID.generate(), box => {
            const lane = asInstanceOf(box, SchemaBox)
            field(lane, "device", PointerField).refer(deviceOf(device).lanes)
            laneOf(lane).index.setValue(at)
            laneOf(lane).note.setValue(note)
        }).unwrap(LaneBox), SchemaBox)
    }

    // moves a lane to `to` in the list and renumbers every lane densely
    export const moveLane = (device: EffectDeviceSchemaBox, from: int, to: int): void => {
        const lanes = [...lanesOf(device)]
        const [moved] = lanes.splice(from, 1)
        lanes.splice(to, 0, moved)
        lanes.forEach((lane, index) => laneOf(lane).index.setValue(index))
    }

    export const removeLane = (device: EffectDeviceSchemaBox, lane: SchemaBox): void => {
        const others = lanesOf(device).filter(each => each !== lane)
        lane.delete()
        others.forEach((each, index) => laneOf(each).index.setValue(index))
    }
}
