import {describe, expect, it} from "vitest"
import {PresetFile} from "./PresetFile"

const NAME = "acme.presets:DeviceBox"
const LANE = "acme.presets:LaneBox"
const schema = [{class: {name: LANE, fields: {
    1: {type: "pointer", name: "device", mandatory: true}, 2: {type: "int32", name: "index", constraints: "index"},
    3: {type: "float32", name: "depth", constraints: "unipolar"}, 4: {type: "field", name: "input"}
}}}, {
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
    const id = "0f1e2d3c-4b5a-4978-8695-a4b3c2d1e0f1"
    it("takes the device's pointers to those boxes, no others", () => {
        const file = (pointers: unknown) => one({}, {boxes: {[id]: {name: LANE, fields: {1: `${id}/20`}}}, pointers})
        expect(() => check(file({groove: `${id}/4`}))).not.toThrow()
        expect(() => check(file({cutoff: `${id}/4`}))).toThrow(/'cutoff' is no pointer/)
        expect(() => check(file({groove: `${id.replace("0", "1")}/4`}))).toThrow(/address of a box of the preset/)
    })
    const boxes = (name: string, fields: object, uuid: string = id): object => one({}, {boxes: {[uuid]: {name, fields}}})
    it("takes the plugin's other boxes as a graph writes them", () => {
        const file = boxes(LANE, {1: `${id}/20`, 2: 0, 3: 0.5})
        expect(check(file)).toBe(file)
    })
    it.each<[string, unknown, RegExp]>([
        ["a box of another plugin", boxes("other:Box", {}), /declares no other box 'other:Box'/],
        ["the device itself", boxes(NAME, {}), /declares no other box/],
        ["a value outside its range", boxes(LANE, {1: `${id}/20`, 3: 2}), /field 3 of acme.presets:LaneBox is 2, allowed is 0 to 1/],
        ["a field that is not there", boxes(LANE, {1: `${id}/20`, 9: 2}), /field 9 of .* is not in schema.json/],
        ["a pointer that is no address", boxes(LANE, {1: 20}), /field 1 of .* must be an address/],
        ["a missing pointer", boxes(LANE, {}), /needs its pointer 'device'/],
        ["an id that is none", boxes(LANE, {1: `${id}/20`}, "x"), /'x' is no uuid/]
    ])("refuses %s in a box", (_, file, message) => {expect(() => check(file)).toThrow(message)})
})
