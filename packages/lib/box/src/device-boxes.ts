import {Procedure, UUID} from "@opendaw/lib-std"
import {PointerTypes} from "./pointer"
import {BoxSchema} from "./schema"
import {BoxGraph} from "./graph"
import {Box} from "./box"
import {Placeholder} from "./placeholder-box"
import {DeviceFields} from "./device-fields"
import {DeviceSchemaBox} from "./device-schema-box"
import {EffectDeviceSchemaBox} from "./effect-device-schema-box"
import {InstrumentDeviceSchemaBox} from "./instrument-device-schema-box"
import {DevicePlaceholderBox} from "./device-placeholder-box"
import {EffectDevicePlaceholderBox} from "./effect-device-placeholder-box"
import {InstrumentDevicePlaceholderBox} from "./instrument-device-placeholder-box"

// the device box class of a schema's kind: effects and instruments have different common fields
export namespace DeviceBoxes {
    export const create = (graph: BoxGraph, uuid: UUID.Bytes, schema: BoxSchema<PointerTypes>,
                           constructor?: Procedure<Box>): DeviceSchemaBox => {
        switch (DeviceFields.shapeOf(schema)) {
            case "effect": return EffectDeviceSchemaBox.create(graph, uuid, schema, constructor)
            case "instrument": return InstrumentDeviceSchemaBox.create(graph, uuid, schema, constructor)
            case "device": return DeviceSchemaBox.create(graph, uuid, schema, constructor)
        }
    }

    export const createPlaceholder = (graph: BoxGraph, uuid: UUID.Bytes, placeholder: Placeholder,
                                      constructor?: Procedure<Box>): DevicePlaceholderBox => {
        switch (DeviceFields.shapeOf(placeholder.schema)) {
            case "effect": return EffectDevicePlaceholderBox.create(graph, uuid, placeholder, constructor)
            case "instrument": return InstrumentDevicePlaceholderBox.create(graph, uuid, placeholder, constructor)
            case "device": return DevicePlaceholderBox.create(graph, uuid, placeholder, constructor)
        }
    }
}
