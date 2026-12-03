import {float, int} from "@opendaw/lib-std"
import {Constraints} from "./constraints"
import {FieldKey} from "./field"
import {PointerTypes} from "./pointer"
import {PointerRules} from "./vertex"
import {ResourceType} from "./box"

export const reserved = Object.freeze({type: "reserved", name: ""} as const)

export type ReservedType = typeof reserved

export type FieldName = {
    name: string
}
export type Referencable<E extends PointerTypes> = {
    pointerRules?: PointerRules<E>
}
export type FieldRecord<E extends PointerTypes> = {
    [K in FieldKey]: AnyField<E> & FieldName
}
export type ClassSchema<E extends PointerTypes> = {
    name: string
    fields: FieldRecord<E>
}
export type BoxSchema<E extends PointerTypes> = Referencable<E> & {
    type: "box"
    class: ClassSchema<E>
    ephemeral?: boolean
    resource?: ResourceType
    tags?: Record<string, string | number | boolean>
}
export type ObjectSchema<E extends PointerTypes> = {
    type: "object"
    class: ClassSchema<E>
}
export type ArrayFieldSchema<E extends PointerTypes> = {
    type: "array",
    element: AnyField<E>
    length: int
}
export type PointerFieldSchema<E extends PointerTypes> = {
    type: "pointer"
    pointerType: E
    mandatory: boolean
}
export type Int32FieldSchema<E extends PointerTypes> = Referencable<E> & {
    type: "int32"
    value?: int
    unit: string
    constraints: Constraints.Int32
}
// constraints: "decibel" is the default decibel mapping decibel(-72.0, -12.0, 0.0), see lib-std value-mapping
export type Float32FieldSchema<E extends PointerTypes> = Referencable<E> & {
    type: "float32"
    value?: float
    unit: string
    constraints: Constraints.Float32
}
export type BooleanFieldSchema<E extends PointerTypes> = Referencable<E> & {
    type: "boolean"
    value?: boolean
}
export type StringFieldSchema<E extends PointerTypes> = Referencable<E> & {
    type: "string"
    value?: string
}
export type BytesFieldSchema<E extends PointerTypes> = Referencable<E> & {
    type: "bytes"
    value?: Int8Array
}
export type PrimitiveFieldSchema<E extends PointerTypes> =
    | Int32FieldSchema<E>
    | Float32FieldSchema<E>
    | BooleanFieldSchema<E>
    | StringFieldSchema<E>
    | BytesFieldSchema<E>
export type FieldSchema<E extends PointerTypes> = Required<Referencable<E>> & {
    type: "field"
}
export type AnyField<E extends PointerTypes> = (
        | FieldSchema<E>
        | PointerFieldSchema<E>
        | PrimitiveFieldSchema<E>
        | ArrayFieldSchema<E>
        | ObjectSchema<E>
        | ReservedType)
    & { deprecated?: true }
