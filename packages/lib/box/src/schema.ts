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
    description?: string // the doc text of the generated script and SDK declarations
    script?: false // the plugin's script module composes it
}
export type ArrayFieldSchema<E extends PointerTypes> = {
    type: "array",
    element: AnyField<E>
    length: int
    description?: string // the doc text of the generated script and SDK declarations
    script?: string | false // the name a script reaches the list by, false when the plugin's script module composes it
}
export type PointerFieldSchema<E extends PointerTypes> = {
    type: "pointer"
    pointerType: E
    mandatory: boolean
    description?: string // the doc text of the generated script and SDK declarations
    script?: string // the name a script reaches the pointer by, when it differs from the field name
    fallback?: false // a deleted target leaves it pointing nowhere instead of at a replacement (a pattern's groove)
}
// what a field's constraints cannot say about it as a parameter (automation, knobs, menus): the rest derives from them
export type ParameterReset = float | boolean | "-Infinity"

export type ParameterSchema = {
    readonly name?: string // the display name, else the field name; in a list "#" stands for the element's number
    readonly curve?: { readonly type: "power", readonly exponent: number } | { readonly type: "center", readonly center: number }
    readonly labels?: ReadonlyArray<string> // stepped values shown as names, a float steps through 0 to the last index
    readonly off?: int // the value shown and typed as "Off"
    readonly offset?: int // added to an integer to show it (1 shows 0 as "1")
    readonly range?: { readonly min: int, readonly max: int } // the knob's range of an integer without one ("any")
    // "frequency": Hz below 1 kHz, kHz above; "bipolar-percent": unipolar as -100 to 100 %; "note": 60 is C3;
    // "octaves": semitones shown in octaves
    readonly format?: "frequency" | "bipolar-percent" | "note" | "octaves"
    readonly unitPrefix?: boolean // a number shown and typed with metric prefixes (ms, kHz)
    readonly fractionDigits?: int
    readonly anchor?: float // the unit value a bipolar knob grows from
    // what Reset restores, when it is not the field's default (a band's own frequency), one per element of a list of
    // objects (Vaporisateur's oscillators), "-Infinity" for a silent decibel value JSON cannot write
    readonly reset?: ParameterReset | ReadonlyArray<ParameterReset>
    // no parameter of an automatable field, as the device had none (Vaporisateur's LFO sync)
    readonly omit?: true
    readonly unit?: string // the unit shown, when it differs from the field's
    readonly description?: string // the doc text of the generated script and SDK declarations
    readonly script?: string // the name a script reaches the field by, when the field's own is taken ("key")
}

export type Int32FieldSchema<E extends PointerTypes> = Referencable<E> & {
    type: "int32"
    value?: int
    unit: string
    constraints: Constraints.Int32
    script?: false // scripts do not reach the field (a migration's version)
    description?: string // the doc text of the generated script and SDK declarations
    parameter?: ParameterSchema
}
// constraints: "decibel" is the default decibel mapping decibel(-72.0, -12.0, 0.0), see lib-std value-mapping
export type Float32FieldSchema<E extends PointerTypes> = Referencable<E> & {
    type: "float32"
    value?: float | "-Infinity" // the string for a silent decibel default, JSON writes no infinity
    unit: string
    constraints: Constraints.Float32
    script?: false // scripts do not reach the field (a migration's version)
    description?: string // the doc text of the generated script and SDK declarations
    parameter?: ParameterSchema
}
export type BooleanFieldSchema<E extends PointerTypes> = Referencable<E> & {
    type: "boolean"
    value?: boolean
    script?: false // scripts do not reach the field (a migration's version)
    description?: string // the doc text of the generated script and SDK declarations
    parameter?: ParameterSchema
}
export type StringFieldSchema<E extends PointerTypes> = Referencable<E> & {
    type: "string"
    value?: string
    values?: ReadonlyArray<string> // the only values it takes, chosen from a list
    script?: false // scripts do not reach the field
    description?: string // the doc text of the generated script and SDK declarations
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
    description?: string // the doc text of the generated script and SDK declarations
}
export type AnyField<E extends PointerTypes> = (
        | FieldSchema<E>
        | PointerFieldSchema<E>
        | PrimitiveFieldSchema<E>
        | ArrayFieldSchema<E>
        | ObjectSchema<E>
        | ReservedType)
    & { deprecated?: true }
