import {Procedure, UUID} from "@opendaw/lib-std"
import {StringField} from "./primitive"
import {BoxGraph} from "./graph"
import {SchemaFields} from "./schema-box"
import {Placeholder} from "./placeholder-box"
import {DevicePlaceholderBox} from "./device-placeholder-box"
import {DeviceFields, InstrumentDeviceFields} from "./device-fields"

// The placeholder of an instrument whose plugin is missing: the icon of its unit stays usable.
export class InstrumentDevicePlaceholderBox extends DevicePlaceholderBox implements InstrumentDeviceFields {
    static create(graph: BoxGraph, uuid: UUID.Bytes, placeholder: Placeholder,
                  constructor?: Procedure<InstrumentDevicePlaceholderBox>): InstrumentDevicePlaceholderBox {
        return graph.stageBox(SchemaFields.withClass(placeholder.schema.class,
            () => new InstrumentDevicePlaceholderBox(placeholder, uuid, graph)), constructor)
    }

    get icon(): StringField {return DeviceFields.typed(this, "icon", StringField)}
}
