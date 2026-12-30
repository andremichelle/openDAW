import {describe, expect, it} from "vitest"
import {PresetFile} from "./PresetFile"

const NAME = "acme.presets:DeviceBox"
const schema = [{class: {name: "acme.presets:LaneBox", fields: {}}}, {
    class: {
        name: NAME, fields: {
            1: {type: "pointer", name: "host"}, 3: {type: "string", name: "label"},
            10: {type: "float32", name: "cutoff", constraints: {min: 20, max: 20000, scaling: "exponential"}},
            11: {type: "float32", name: "level", constraints: {min: -72, mid: -12, max: 0, scaling: "decibel"}},
            12: {type: "int32", name: "mode", constraints: {length: 3}},
            13: {type: "boolean", name: "wheel-on"},
            14: {type: "int32", name: "size", constraints: {values: [1, 2, 4]}},
            15: {type: "float32", name: "old", constraints: "any", deprecated: true},
            16: {type: "array", name: "steps", length: 2, element: {type: "object", class: {name: "Step", fields: {1: {type: "float32", name: "velocity", constraints: "unipolar"}}}}},
            17: {type: "pointer", name: "groove"}, 18: {type: "string", name: "text"}
        }
    }
}]
const one = (values: object, more: object = {}): object => ({presets: [{name: "A", values, ...more}]})
const check = (file: unknown): unknown => PresetFile.check(file, schema, NAME)

describe("PresetFile", () => {
    it("takes values of every kind", () => {
        const file = {
            license: "CC0-1.0", keep: ["wheelOn"], presets: [
                {name: "A", group: "Pads", author: "Ada", values: {cutoff: 20, level: "-Infinity", mode: 2, size: 4, "steps.1.velocity": 0.5, text: ""}},
                {name: "A", group: "Leads", values: {}}, {name: "A", values: {level: 0}}
            ]
        }
        expect(check(file)).toBe(file)
    })
    it.each<[string, unknown, RegExp]>([
        ["a value outside its range", one({cutoff: 10}), /'A': 'cutoff' is 10, allowed is 20 to 20000/],
        ["an entry past the last", one({mode: 3}), /'mode' is 3, allowed is 0 to 2/],
        ["a value that is not in the list", one({size: 3}), /allowed are 1, 2, 4/],
        ["a broken integer", one({mode: 0.5}), /must be an integer/],
        ["a number for a switch", one({wheelOn: 1}), /must be a boolean/],
        ["silence outside of decibels", one({cutoff: "-Infinity"}), /must be a number/],
        ["an unknown field", one({cutof: 100}), /names 'cutof', which is no value/],
        ["a field of the device", one({label: "x"}), /names 'label'/],
        ["a pointer", one({groove: "x"}), /names 'groove'/],
        ["a retired field", one({old: 1}), /names 'old'/],
        ["an element past the end", one({"steps.2.velocity": 1}), /names 'steps.2.velocity'/],
        ["a kept field", {keep: ["steps"], ...one({"steps.0.velocity": 1})}, /which 'keep' names/],
        ["an unknown kept field", {keep: ["whel"], ...one({})}, /'keep' names 'whel'/],
        ["a misspelled key", one({}, {grop: "Pads"}), /unknown key 'grop'/],
        ["a name twice in a group", {presets: [{name: "A", values: {}}, {name: "A", values: {}}]}, /'A' is there twice/],
        ["a preset without a name", {presets: [{values: {}}]}, /entry 1 has no name/],
        ["a preset without values", {presets: [{name: "A"}]}, /'A' has no values/],
        ["no presets", {presets: []}, /must hold a list 'presets'/],
        ["another shape", [], /must be an object/]
    ])("refuses %s", (_, file, reason) => {expect(() => check(file)).toThrow(reason)})
})
