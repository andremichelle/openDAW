import {Procedure, UUID} from "@opendaw/lib-std"
import {Int32Field} from "./primitive"
import {BoxGraph} from "./graph"
import {SchemaFields} from "./schema-box"
import {Placeholder} from "./placeholder-box"
import {DevicePlaceholderBox} from "./device-placeholder-box"
import {DeviceFields, EffectDeviceFields} from "./device-fields"

// The placeholder of an effect whose plugin is missing: its place in the chain stays usable.
export class EffectDevicePlaceholderBox extends DevicePlaceholderBox implements EffectDeviceFields {
    static create(graph: BoxGraph, uuid: UUID.Bytes, placeholder: Placeholder,
                  constructor?: Procedure<EffectDevicePlaceholderBox>): EffectDevicePlaceholderBox {
        return graph.stageBox(SchemaFields.withClass(placeholder.schema.class,
            () => new EffectDevicePlaceholderBox(placeholder, uuid, graph)), constructor)
    }

    get index(): Int32Field {return DeviceFields.typed(this, "index", Int32Field)}
}
