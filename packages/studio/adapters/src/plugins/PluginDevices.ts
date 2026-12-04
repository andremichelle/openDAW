import {panic, Procedure, UUID} from "@opendaw/lib-std"
import {
    BoxGraph,
    BoxSchema,
    DeviceFields,
    EffectDeviceSchemaBox,
    InstrumentDeviceSchemaBox,
    PointerField,
    PointerTypes,
    SchemaRegistry
} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"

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

    // a plugin's pointer to the output it listens to (a compressor's key input)
    export const isSideChain = (pointer: PointerField): pointer is PointerField<Pointers.SideChain> =>
        pointer.pointerType === Pointers.SideChain

    // a plugin's pointer to an audio file (a convolver's impulse response)
    export const isAudioFile = (pointer: PointerField): pointer is PointerField<Pointers.AudioFile> =>
        pointer.pointerType === Pointers.AudioFile
}
