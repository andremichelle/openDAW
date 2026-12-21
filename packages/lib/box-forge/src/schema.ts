import {Func, int, Objects} from "@opendaw/lib-std"
import {FieldRecord, PointerTypes, reserved, ResourceType} from "@opendaw/lib-box"
import type {BoxSchema} from "@opendaw/lib-box"

export {reserved}
export type {
    AnyField, ArrayFieldSchema, BooleanFieldSchema, BoxSchema, BytesFieldSchema, ClassSchema, FieldName, FieldRecord,
    FieldSchema, Float32FieldSchema, Int32FieldSchema, ObjectSchema, PointerFieldSchema, PrimitiveFieldSchema,
    Referencable, ReservedType
} from "@opendaw/lib-box"
export type {ResourceType}

export const deprecated = true

export const reserveMany = <Keys extends int[]>(..._keys: Keys): Record<Keys[int], typeof reserved> =>
    ({} as Record<Keys[int], typeof reserved>)

export type Schema<E extends PointerTypes> = {
    path: string // the path to the folder to output the TypeScript files
    pointers: {
        from: string // the path to the pointer-type enum
        enum: string // the name of the exported pointer-type enum
        print: Func<E, string> // a function that turns the enum value into source code (Ptr.A > "Ptr.A")
    }
    rust?: {
        path: string // output file for the generated Rust box-schema registry (registry.rs)
    }
    boxes: ReadonlyArray<BoxSchema<E>>
    constants?: Record<string, object> // plain data, written to constants.ts as read-only literals, exported from the index
}

// utility methods to build schema
//
export const mergeFields =
    <E extends PointerTypes, U extends FieldRecord<E>, V extends FieldRecord<E>>(
        u: U, v: Objects.Disjoint<U, V>): U & V => Objects.mergeNoOverlap(u, v)