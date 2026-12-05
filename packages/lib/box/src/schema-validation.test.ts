import {describe, expect, it} from "vitest"
import {SchemaValidation} from "./schema-validation"

const box = (fields: unknown, name: unknown = "acme.x:Box") => ({type: "box", class: {name, fields}})

describe("SchemaValidation", () => {
    it("accepts a plain box", () => {
        expect(() => SchemaValidation.check(box({
            1: {type: "pointer", name: "host", pointerType: 3, mandatory: true},
            2: {type: "int32", name: "steps", constraints: {min: 1, max: 32}, unit: ""},
            3: {type: "float32", name: "gain", constraints: "decibel", unit: "dB"},
            4: {type: "array", name: "lanes", length: 8, element: {type: "object", class: {name: "Lane", fields: {
                1: {type: "boolean", name: "mute"}}}}},
            5: {type: "reserved", name: ""}
        }))).not.toThrow()
    })
    it("refuses names that are no names", () => {
        expect(() => SchemaValidation.check(box({}, "__proto__"))).toThrow(/is no box name/)
        expect(() => SchemaValidation.check(box({}, "a b"))).toThrow(/is no box name/)
        expect(() => SchemaValidation.check(box({1: {type: "boolean", name: "__proto__"}}))).toThrow(/no field name/)
        expect(() => SchemaValidation.check(box({1: {type: "boolean", name: "x"}, 2: {type: "string", name: "x"}})))
            .toThrow(/declared twice/)
    })
    it("refuses keys, types and constraints a box cannot build", () => {
        expect(() => SchemaValidation.check(box({x: {type: "boolean", name: "a"}}))).toThrow(/is no field key/)
        expect(() => SchemaValidation.check(box({0: {type: "boolean", name: "a"}}))).toThrow(/is no field key/)
        expect(() => SchemaValidation.check(box({1: {type: "matrix", name: "a"}}))).toThrow(/no field type/)
        expect(() => SchemaValidation.check(box({1: {type: "int32", name: "a", unit: ""}}))).toThrow(/needs constraints/)
        expect(() => SchemaValidation.check(box({1: {type: "float32", name: "a", unit: "", constraints: {min: 1, max: 0}}})))
            .toThrow(/need min and max/)
    })
    it("refuses arrays too long or nested too deep", () => {
        expect(() => SchemaValidation.check(box({1: {type: "array", name: "a", length: -1, element: {type: "boolean", name: ""}}})))
            .toThrow(/holds 0 to/)
        expect(() => SchemaValidation.check(box({1: {type: "array", name: "a", length: 1e9, element: {type: "boolean", name: ""}}})))
            .toThrow(/holds 0 to/)
        const wide = {type: "array", name: "a", length: 4096, element: {type: "array", name: "", length: 4096, element: {type: "boolean", name: ""}}}
        expect(() => SchemaValidation.check(box({1: wide}))).toThrow(/more than/)
        const deep = Array.from({length: 20}).reduce<unknown>(inner => ({type: "object", name: "o", class: {name: "O", fields: {1: inner}}}),
            {type: "boolean", name: "b"})
        expect(() => SchemaValidation.check(box({1: deep}))).toThrow(/nested deeper/)
    })
})
