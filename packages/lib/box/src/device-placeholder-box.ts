import {Procedure, UUID} from "@opendaw/lib-std"
import {PointerField, PointerTypes} from "./pointer"
import {BooleanField, Int32Field, StringField} from "./primitive"
import {BoxGraph} from "./graph"
import {SchemaFields} from "./schema-box"
import {Placeholder, PlaceholderBox} from "./placeholder-box"
import {DeviceFields} from "./device-fields"

// The placeholder of a device whose plugin is missing: the fields every device has stay typed and usable.
export class DevicePlaceholderBox extends PlaceholderBox implements DeviceFields {
    static create(graph: BoxGraph, uuid: UUID.Bytes, placeholder: Placeholder,
                  constructor?: Procedure<DevicePlaceholderBox>): DevicePlaceholderBox {
        return graph.stageBox(SchemaFields.withClass(placeholder.schema.class,
            () => new DevicePlaceholderBox(placeholder, uuid, graph)), constructor)
    }

    get host(): PointerField<PointerTypes> {return DeviceFields.typed(this, "host", PointerField)}
    get index(): Int32Field {return DeviceFields.typed(this, "index", Int32Field)}
    get label(): StringField {return DeviceFields.typed(this, "label", StringField)}
    get enabled(): BooleanField {return DeviceFields.typed(this, "enabled", BooleanField)}
    get minimized(): BooleanField {return DeviceFields.typed(this, "minimized", BooleanField)}
}
