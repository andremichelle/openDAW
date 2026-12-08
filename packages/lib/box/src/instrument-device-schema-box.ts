import {Procedure, UUID} from "@opendaw/lib-std"
import {PointerTypes} from "./pointer"
import {StringField} from "./primitive"
import {BoxSchema} from "./schema"
import {BoxGraph} from "./graph"
import {SchemaFields} from "./schema-box"
import {DeviceSchemaBox} from "./device-schema-box"
import {DeviceFields, InstrumentDeviceFields} from "./device-fields"

// An instrument built from its schema: the icon of its unit too.
export class InstrumentDeviceSchemaBox extends DeviceSchemaBox implements InstrumentDeviceFields {
    static create(graph: BoxGraph, uuid: UUID.Bytes, schema: BoxSchema<PointerTypes>,
                  constructor?: Procedure<InstrumentDeviceSchemaBox>): InstrumentDeviceSchemaBox {
        return graph.stageBox(SchemaFields.withClass(schema.class, () => new InstrumentDeviceSchemaBox(schema, uuid, graph)), constructor)
    }

    get icon(): StringField {return DeviceFields.typed(this, "icon", StringField)}
}
