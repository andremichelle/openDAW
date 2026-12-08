import {ByteArrayOutput, panic} from "@opendaw/lib-std"
import {PointerTypes} from "./pointer"
import {AnyField, BoxSchema, FieldRecord} from "./schema"

// the schema bytes the engine reads (crates/boxgraph schema_codec.rs), reserved and deprecated keys are left out
export namespace SchemaEncoding {
    const Tags = {int32: 0, float32: 1, boolean: 2, string: 3, bytes: 4, pointer: 5, field: 6, object: 7, array: 8} as const

    export const encode = (schema: BoxSchema<PointerTypes>): ArrayBufferLike => {
        const output = ByteArrayOutput.create()
        output.writeString(schema.class.name)
        writeFields(output, schema.class.fields)
        return output.toArrayBuffer()
    }

    const writeFields = (output: ByteArrayOutput, fields: FieldRecord<PointerTypes>): void => {
        const entries = Object.entries(fields).filter(([, field]) => field.type !== "reserved" && field.deprecated !== true)
        output.writeShort(entries.length)
        entries.forEach(([key, field]) => {
            output.writeShort(Number(key))
            writeType(output, field)
        })
    }

    const writeType = (output: ByteArrayOutput, field: AnyField<PointerTypes>): void => {
        if (field.type === "reserved") {return panic("A reserved key has no type")}
        output.writeByte(Tags[field.type])
        if (field.type === "object") {
            writeFields(output, field.class.fields)
        } else if (field.type === "array") {
            output.writeInt(field.length)
            writeType(output, field.element)
        }
    }
}
