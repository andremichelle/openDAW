import {panic, Procedure, UUID} from "@opendaw/lib-std"
import {
    BoxGraph,
    BoxSchema,
    DeviceFields,
    EffectDeviceSchemaBox,
    InstrumentDeviceSchemaBox,
    PointerTypes,
    SchemaRegistry
} from "@opendaw/lib-box"

// The device boxes of stock plugins, built from the catalogue's copies of their schemas before the plugins load. An
// effect and an instrument have different common fields, each has its own class.
export namespace PluginDevices {
    const schemaOf = (boxType: string, shape: DeviceFields.Shape): BoxSchema<PointerTypes> => {
        const schema = SchemaRegistry.find(boxType).unwrap(`no schema for '${boxType}'`)
        return DeviceFields.shapeOf(schema) === shape ? schema : panic(`'${boxType}' is no ${shape}`)
    }

    export const createEffect = (graph: BoxGraph, boxType: string, uuid: UUID.Bytes,
                                 constructor?: Procedure<EffectDeviceSchemaBox>): EffectDeviceSchemaBox =>
        EffectDeviceSchemaBox.create(graph, uuid, schemaOf(boxType, "effect"), constructor)

    export const createInstrument = (graph: BoxGraph, boxType: string, uuid: UUID.Bytes,
                                     constructor?: Procedure<InstrumentDeviceSchemaBox>): InstrumentDeviceSchemaBox =>
        InstrumentDeviceSchemaBox.create(graph, uuid, schemaOf(boxType, "instrument"), constructor)
}
