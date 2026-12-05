import {Procedure, UUID} from "@opendaw/lib-std"
import {PointerField, PointerTypes} from "./pointer"
import {BooleanField, StringField} from "./primitive"
import {BoxSchema} from "./schema"
import {BoxGraph} from "./graph"
import {SchemaBox, SchemaFields} from "./schema-box"
import {DeviceFields} from "./device-fields"

export class DeviceSchemaBox extends SchemaBox implements DeviceFields {
    static create(graph: BoxGraph, uuid: UUID.Bytes, schema: BoxSchema<PointerTypes>,
                  constructor?: Procedure<DeviceSchemaBox>): DeviceSchemaBox {
        return graph.stageBox(SchemaFields.withClass(schema.class, () => new DeviceSchemaBox(schema, uuid, graph)), constructor)
    }

    get host(): PointerField<PointerTypes> {return DeviceFields.typed(this, "host", PointerField)}
    get label(): StringField {return DeviceFields.typed(this, "label", StringField)}
    get enabled(): BooleanField {return DeviceFields.typed(this, "enabled", BooleanField)}
    get minimized(): BooleanField {return DeviceFields.typed(this, "minimized", BooleanField)}
}
