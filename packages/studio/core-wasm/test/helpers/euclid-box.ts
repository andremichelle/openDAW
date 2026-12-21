import {asInstanceOf, int, UUID} from "@opendaw/lib-std"
import {
    ArrayField,
    BoxGraph,
    DeviceFields,
    EffectDeviceSchemaBox,
    Field,
    Int32Field,
    PointerField,
    SchemaBox,
    SchemaObjectField,
    SchemaRegistry
} from "@opendaw/lib-box"
import {PluginDevices} from "@opendaw/studio-adapters"

// Euclid built from its plugin schemas (plans/done/opendaw-plugin-euclid.md, step 4): the device, its lanes, their rhythms
export namespace EuclidBox {
    export const StateKey = 0xFFF
    export const NoPattern = -2

    export const create = (graph: BoxGraph, host: Field, {pattern = 0, length = 0}: { pattern?: int, length?: int } = {}): EffectDeviceSchemaBox =>
        PluginDevices.createEffect(graph, "EuclidDeviceBox", UUID.generate(), box => {
            box.host.refer(host)
            DeviceFields.typed(box, "pattern", Int32Field).setValue(pattern)
            DeviceFields.typed(box, "length", Int32Field).setValue(length)
        })

    export const lanesOf = (device: EffectDeviceSchemaBox): ReadonlyArray<SchemaBox> =>
        device.field("lanes").unwrap("lanes").pointerHub.incoming().map(({box}) => asInstanceOf(box, SchemaBox))
            .sort((a, b) => DeviceFields.typed(a, "index", Int32Field).getValue() - DeviceFields.typed(b, "index", Int32Field).getValue())

    export const addLane = (graph: BoxGraph, device: EffectDeviceSchemaBox, note: int): SchemaBox => {
        const at = lanesOf(device).length
        return asInstanceOf(SchemaRegistry.create(graph, "EuclidLaneBox", UUID.generate(), box => {
            const lane = asInstanceOf(box, SchemaBox)
            DeviceFields.typed(lane, "device", PointerField).refer(device.field("lanes").unwrap("lanes"))
            DeviceFields.typed(lane, "index", Int32Field).setValue(at)
            DeviceFields.typed(lane, "note", Int32Field).setValue(note)
        }).unwrap("lane"), SchemaBox)
    }

    // a rhythm field of a lane in a pattern (0 to 7): steps, pulses, rotate and so on
    export const rhythm = (lane: SchemaBox, pattern: int, name: string): Int32Field =>
        DeviceFields.typed(lane, `${name}${"ABCDEFGH"[pattern]}`, Int32Field)

    export const groove = (device: EffectDeviceSchemaBox, pattern: int): PointerField =>
        DeviceFields.typed(asInstanceOf(DeviceFields.typed(device, "patterns", ArrayField).fields()[pattern], SchemaObjectField),
            "groove", PointerField)
}
