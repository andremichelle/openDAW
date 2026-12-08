import {int, isDefined, isRecord, isValidIdentifier, panic, Strings} from "@opendaw/lib-std"
import {BoxSchema} from "./schema"
import {PointerTypes} from "./pointer"
import {SchemaFields} from "./schema-box"

// The shape of a box schema that arrives at runtime (a plugin's schema.json): what a box built from it can hold
export namespace SchemaValidation {
    export const MAX_DEPTH = 16
    export const MAX_ELEMENTS = 1 << 16
    export const MAX_CELLS = 1 << 20
    const FORBIDDEN = ["__proto__", "constructor", "prototype"]
    const INT32 = ["non-negative", "positive", "index", "any"]
    const FLOAT32 = ["unipolar", "bipolar", "decibel", "non-negative", "positive", "any"]
    const TYPES = ["reserved", "field", "pointer", "int32", "float32", "boolean", "string", "bytes", "array", "object"]
    const PRIMITIVES = ["int32", "float32", "boolean", "string", "bytes"]
    const RESOURCES = ["preserved", "internal", "shared"]

    const isName = (value: unknown): value is string =>
        typeof value === "string" && value.length > 0 && value.length <= 256 && !FORBIDDEN.includes(value)

    const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)

    const int32Constraints = (path: string, value: unknown): void => {
        if (typeof value === "string") {
            if (!INT32.includes(value)) {panic(`${path}: '${value}' is no integer constraint`)}
            return
        }
        if (!isRecord(value)) {return panic(`${path}: an integer needs constraints`)}
        const {min, max, length, values} = value
        const valid = (Number.isInteger(min) && Number.isInteger(max) && Number(min) <= Number(max))
            || (Number.isInteger(length) && Number(length) > 0)
            || (Array.isArray(values) && values.length > 0 && values.every(Number.isInteger))
        if (!valid) {panic(`${path}: the integer constraints need min and max, a length or values`)}
    }

    const float32Constraints = (path: string, value: unknown): void => {
        if (typeof value === "string") {
            if (!FLOAT32.includes(value)) {panic(`${path}: '${value}' is no float constraint`)}
            return
        }
        if (!isRecord(value) || !isNumber(value.min) || !isNumber(value.max) || value.min > value.max) {
            panic(`${path}: the float constraints need min and max`)
        }
    }

    const isPointerType = (value: unknown): boolean => Number.isInteger(value) || (typeof value === "string" && value.length > 0)

    const pointerRules = (path: string, value: unknown, required: boolean): void => {
        if (!isDefined(value) && !required) {return}
        if (!isRecord(value) || !Array.isArray(value.accepts) || !value.accepts.every(isPointerType)
            || typeof value.mandatory !== "boolean" || (isDefined(value.exclusive) && typeof value.exclusive !== "boolean")) {
            panic(`${path}: the pointer rules need a list of pointer types and mandatory true or false`)
        }
    }

    const defaultValue = (path: string, type: string, value: unknown): void => {
        if (!isDefined(value)) {return}
        const valid = type === "int32" ? Number.isInteger(value)
            : type === "float32" ? isNumber(value) || value === "-Infinity"
                : type === "boolean" ? typeof value === "boolean"
                    : type === "string" ? typeof value === "string"
                        : type === "bytes" ? value instanceof Int8Array : false
        if (!valid) {panic(`${path}: the default value is no ${type}`)}
    }

    // the field and what it holds, returns the number of values a box keeps for it
    const field = (path: string, value: unknown, depth: int): int => {
        if (depth > MAX_DEPTH) {return panic(`${path}: nested deeper than ${MAX_DEPTH}`)}
        if (!isRecord(value) || typeof value.type !== "string" || !TYPES.includes(value.type)) {
            return panic(`${path}: no field type`)
        }
        if (PRIMITIVES.includes(value.type) || value.type === "field") {
            pointerRules(path, value.pointerRules, value.type === "field")
            defaultValue(path, value.type, value.value)
        }
        switch (value.type) {
            case "int32":
                int32Constraints(path, value.constraints)
                return 1
            case "float32":
                float32Constraints(path, value.constraints)
                return 1
            case "pointer":
                if (!isPointerType(value.pointerType)) {panic(`${path}: no pointer type`)}
                if (typeof value.mandatory !== "boolean") {panic(`${path}: a pointer is mandatory true or false`)}
                return 1
            case "array": {
                const length = value.length
                if (!Number.isInteger(length) || Number(length) < 0 || Number(length) > MAX_ELEMENTS) {
                    return panic(`${path}: an array holds 0 to ${MAX_ELEMENTS} elements`)
                }
                if (isRecord(value.element) && value.element.type === "reserved") {return panic(`${path}: an array holds no reserved elements`)}
                return Number(length) * field(`${path}[]`, value.element, depth + 1)
            }
            case "object":
                return isRecord(value.class) ? fields(path, value.class.fields, depth + 1) : panic(`${path}: an object needs a class`)
            default:
                return 1
        }
    }

    // the identifier a box addresses the field by (SchemaFields.identifierOf), without panicking
    const identifierOf = (path: string, name: unknown): string => {
        if (!isName(name)) {return panic(`${path}: no field name`)}
        const identifier = isValidIdentifier(name) ? name : Strings.hyphenToCamelCase(name)
        if (!isValidIdentifier(identifier) || SchemaFields.ReservedNames.has(identifier)) {
            return panic(`${path}: '${name}' is no field name`)
        }
        return identifier
    }

    const fields = (path: string, record: unknown, depth: int): int => {
        if (!isRecord(record)) {return panic(`${path}: no fields`)}
        const names: Array<string> = []
        return Object.entries(record).reduce((cells, [key, value]) => {
            const fieldKey = Number(key)
            if (!Number.isInteger(fieldKey) || String(fieldKey) !== key || fieldKey < 1 || fieldKey > 0x7fff) {
                return panic(`${path}: '${key}' is no field key`)
            }
            if (isRecord(value) && value.type !== "reserved") {
                const identifier = identifierOf(`${path}/${key}`, value.name)
                if (names.includes(identifier)) {return panic(`${path}: '${identifier}' is declared twice`)}
                names.push(identifier)
            }
            const total = cells + field(`${path}/${key}`, value, depth)
            return total > MAX_CELLS ? panic(`${path}: holds more than ${MAX_CELLS} values`) : total
        }, 0)
    }

    const tags = (name: string, value: unknown): void => {
        if (!isDefined(value)) {return}
        if (!isRecord(value) || !Object.values(value).every(tag => typeof tag === "string" || isNumber(tag) || typeof tag === "boolean")) {
            panic(`${name}: tags map names to a string, number or boolean`)
        }
    }

    // panics with the first reason the schema cannot build a box
    export const check: (schema: unknown) => asserts schema is BoxSchema<PointerTypes> = (schema: unknown) => {
        if (!isRecord(schema) || schema.type !== "box" || !isRecord(schema.class)) {return panic("no box schema")}
        const name = schema.class.name
        if (!isName(name) || !/^[A-Za-z0-9_.:-]+$/.test(name)) {return panic(`'${String(name)}' is no box name`)}
        pointerRules(name, schema.pointerRules, false)
        tags(name, schema.tags)
        if (isDefined(schema.ephemeral) && typeof schema.ephemeral !== "boolean") {return panic(`${name}: ephemeral is true or false`)}
        if (isDefined(schema.resource) && !RESOURCES.includes(String(schema.resource))) {return panic(`${name}: no resource type`)}
        fields(name, schema.class.fields, 0)
    }
}
