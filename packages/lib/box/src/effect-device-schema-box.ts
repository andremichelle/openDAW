import {Procedure, UUID} from "@opendaw/lib-std"
import {PointerTypes} from "./pointer"
import {Int32Field} from "./primitive"
import {BoxSchema} from "./schema"
import {BoxGraph} from "./graph"
import {SchemaFields} from "./schema-box"
import {DeviceSchemaBox} from "./device-schema-box"
import {DeviceFields, EffectDeviceFields} from "./device-fields"

// An audio or a MIDI effect built from its schema: its place in the chain too.
export class EffectDeviceSchemaBox extends DeviceSchemaBox implements EffectDeviceFields {
    static create(graph: BoxGraph, uuid: UUID.Bytes, schema: BoxSchema<PointerTypes>,
                  constructor?: Procedure<EffectDeviceSchemaBox>): EffectDeviceSchemaBox {
        return graph.stageBox(SchemaFields.withClass(schema.class, () => new EffectDeviceSchemaBox(schema, uuid, graph)), constructor)
    }

    get index(): Int32Field {return DeviceFields.typed(this, "index", Int32Field)}
}
