// A plugin box's parameters come from its schema (plans/opendaw-plugins.md, step 5): every field that accepts
// automation, its mapping from the constraints, its display from the unit, what constraints cannot say from `parameter`.
import {describe, expect, it} from "vitest"
import {isAbsent, Option, UUID} from "@opendaw/lib-std"
import {BoxGraph, BoxSchema, PointerTypes, SchemaBox} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {SchemaParameters} from "./SchemaParameters"

const Automatable = {accepts: [Pointers.Modulation, Pointers.Automation], mandatory: false}

const Schema: BoxSchema<PointerTypes> = {
    type: "box", class: {
        name: "ParameterTestBox", fields: {
            10: {type: "float32", name: "gain", pointerRules: Automatable, constraints: {min: -24, max: 24, scaling: "linear"}, unit: "dB"},
            11: {type: "float32", name: "cut-off", pointerRules: Automatable, constraints: {min: 20, max: 20000, scaling: "exponential"}, unit: "Hz"},
            12: {type: "float32", name: "mix", pointerRules: Automatable, constraints: "unipolar", unit: ""},
            13: {type: "float32", name: "pan", pointerRules: Automatable, constraints: "bipolar", unit: "", parameter: {anchor: 0.5}},
            14: {type: "float32", name: "level", pointerRules: Automatable, constraints: {min: -72, mid: -12, max: 0, scaling: "decibel"}, unit: "dB"},
            15: {type: "float32", name: "free", pointerRules: Automatable, constraints: "any", unit: ""},
            16: {
                type: "int32", name: "over-sampling", pointerRules: Automatable, constraints: {length: 3}, unit: "",
                parameter: {name: "Oversampling", labels: ["2x", "4x", "8x"]}
            },
            17: {type: "boolean", name: "bypass", pointerRules: Automatable},
            18: {type: "float32", name: "hidden", constraints: {min: 0, max: 1, scaling: "linear"}, unit: ""},
            20: {
                type: "object", name: "band", class: {
                    name: "TestBand", fields: {
                        1: {type: "float32", name: "frequency", pointerRules: Automatable, constraints: {min: 20, max: 20000, scaling: "exponential"}, unit: "Hz"}
                    }
                }
            }
        }
    }
}

describe("SchemaParameters", () => {
    const graph = new BoxGraph(Option.None)
    graph.beginTransaction()
    const descriptions = SchemaParameters.describe(SchemaBox.create(graph, UUID.generate(), Schema))
    const byName = (name: string): SchemaParameters.Description => {
        const found = descriptions.find(description => description.name === name)
        if (isAbsent(found)) {throw new Error(`no parameter '${name}' in ${descriptions.map(({name}) => name).join(", ")}`)}
        return found
    }

    it("makes a parameter of every automatable field with a range, also inside objects", () => {
        expect(descriptions.map(({name}) => name))
            .toEqual(["Gain", "Cut Off", "Mix", "Pan", "Level", "Oversampling", "Bypass", "Band Frequency"])
    })

    it("maps values as the constraints say", () => {
        const number = (name: string) => {
            const description = byName(name)
            if (description.type !== "number") {throw new Error(`${name} is no number`)}
            return description
        }
        expect(number("Gain").valueMapping.y(0.5)).toBeCloseTo(0.0)
        expect(number("Cut Off").valueMapping.y(0.5)).toBeCloseTo(Math.sqrt(20 * 20000))
        expect(number("Mix").valueMapping.y(1.0)).toBeCloseTo(1.0)
        expect(number("Pan").valueMapping.y(0.0)).toBeCloseTo(-1.0)
        expect(number("Pan").anchor).toBe(0.5)
        expect(number("Level").valueMapping.y(1.0)).toBeCloseTo(0.0)
        expect(number("Oversampling").valueMapping.y(1.0)).toBe(2)
        expect(number("Oversampling").stringMapping.x(1).value).toBe("4x")
        expect(number("Gain").stringMapping.x(-6.0).unit).toBe("dB")
        expect(byName("Bypass").type).toBe("boolean")
    })
})
