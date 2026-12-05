import {int, isRecord, panic} from "@opendaw/lib-std"

// The shape of a box schema that arrives at runtime (a plugin's schema.json): what a box built from it can hold
export namespace SchemaValidation {
    export const MAX_DEPTH = 16
    export const MAX_ELEMENTS = 1 << 16
    export const MAX_CELLS = 1 << 20
    const FORBIDDEN = ["__proto__", "constructor", "prototype"]
    const INT32 = ["non-negative", "positive", "index", "any"]
    const FLOAT32 = ["unipolar", "bipolar", "decibel", "non-negative", "positive", "any"]
    const TYPES = ["reserved", "field", "pointer", "int32", "float32", "boolean", "string", "bytes", "array", "object"]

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

    // the field and what it holds, returns the number of values a box keeps for it
    const field = (path: string, value: unknown, depth: int): int => {
        if (depth > MAX_DEPTH) {return panic(`${path}: nested deeper than ${MAX_DEPTH}`)}
        if (!isRecord(value) || typeof value.type !== "string" || !TYPES.includes(value.type)) {
            return panic(`${path}: no field type`)
        }
        switch (value.type) {
            case "int32":
                int32Constraints(path, value.constraints)
                return 1
            case "float32":
                float32Constraints(path, value.constraints)
                return 1
            case "pointer":
                if (!isNumber(value.pointerType) && typeof value.pointerType !== "string") {panic(`${path}: no pointer type`)}
                return 1
            case "array": {
                const length = value.length
                if (!Number.isInteger(length) || Number(length) < 0 || Number(length) > MAX_ELEMENTS) {
                    return panic(`${path}: an array holds 0 to ${MAX_ELEMENTS} elements`)
                }
                return Number(length) * field(`${path}[]`, value.element, depth + 1)
            }
            case "object":
                return isRecord(value.class) ? fields(path, value.class.fields, depth + 1) : panic(`${path}: an object needs a class`)
            default:
                return 1
        }
    }

    const fields = (path: string, record: unknown, depth: int): int => {
        if (!isRecord(record)) {return panic(`${path}: no fields`)}
        const names: Array<string> = []
        return Object.entries(record).reduce((cells, [key, value]) => {
            const fieldKey = Number(key)
            if (!/^\d+$/.test(key) || fieldKey < 1 || fieldKey > 0x7fff) {return panic(`${path}: '${key}' is no field key`)}
            if (isRecord(value) && value.type !== "reserved") {
                if (!isName(value.name)) {return panic(`${path}/${key}: no field name`)}
                if (names.includes(value.name)) {return panic(`${path}: '${value.name}' is declared twice`)}
                names.push(value.name)
            }
            const total = cells + field(`${path}/${key}`, value, depth)
            return total > MAX_CELLS ? panic(`${path}: holds more than ${MAX_CELLS} values`) : total
        }, 0)
    }

    // panics with the first reason the schema cannot build a box
    export const check = (schema: unknown): void => {
        if (!isRecord(schema) || schema.type !== "box" || !isRecord(schema.class)) {return panic("no box schema")}
        const name = schema.class.name
        if (!isName(name) || !/^[A-Za-z0-9_.:-]+$/.test(name)) {return panic(`'${String(name)}' is no box name`)}
        fields(name, schema.class.fields, 0)
    }
}
