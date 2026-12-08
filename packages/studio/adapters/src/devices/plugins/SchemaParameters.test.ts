// A plugin box's parameters come from its schema (plans/opendaw-plugins.md, step 5): every field that accepts
// automation, its mapping from the constraints, its display from the unit, what constraints cannot say from `parameter`.
import {describe, expect, it} from "vitest"
import {isAbsent, Option, StringMapping, UUID, ValueMapping} from "@opendaw/lib-std"
import {AnyField, BoxGraph, BoxSchema, PointerTypes, SchemaBox} from "@opendaw/lib-box"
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
        expect(number("Pan").stringMapping.x(-0.5)).toEqual(StringMapping.percent().x(-0.5))
        expect(number("Pan").stringMapping.x(-0.5).value).toBe("-50")
        expect(number("Level").valueMapping.y(1.0)).toBeCloseTo(0.0)
        expect(number("Oversampling").valueMapping.y(1.0)).toBe(2)
        expect(number("Oversampling").stringMapping.x(1).value).toBe("4x")
        expect(number("Gain").stringMapping.x(-6.0).unit).toBe("dB")
        expect(byName("Bypass").type).toBe("boolean")
    })

    it("shows an automatable integer without labels as a number in its display unit", () => {
        const graph = new BoxGraph(Option.None)
        graph.beginTransaction()
        const [steps] = SchemaParameters.describe(SchemaBox.create(graph, UUID.generate(), {
            type: "box", class: {
                name: "ParameterIntegerTestBox", fields: {
                    10: {type: "int32", name: "steps", pointerRules: Automatable, constraints: {min: 1, max: 16}, unit: "", parameter: {unit: "st"}}
                }
            }
        }))
        graph.endTransaction()
        if (steps.type !== "number") {throw new Error("steps is no number")}
        expect(steps.valueMapping.y(1.0)).toBe(16)
        expect(steps.stringMapping.x(7)).toEqual(StringMapping.numeric({unit: "st", fractionDigits: 0}).x(7))
    })

    it("shows a frequency in Hz below 1 kHz and in kHz above, typed with a unit prefix", () => {
        const graph = new BoxGraph(Option.None)
        graph.beginTransaction()
        const [cutoff] = SchemaParameters.describe(SchemaBox.create(graph, UUID.generate(), {
            type: "box", class: {
                name: "ParameterFrequencyTestBox", fields: {
                    10: {
                        type: "float32", name: "cutoff", pointerRules: Automatable, unit: "Hz",
                        constraints: {min: 20, max: 20000, scaling: "exponential"}, parameter: {format: "frequency"}
                    }
                }
            }
        }))
        graph.endTransaction()
        if (cutoff.type !== "number") {throw new Error("cutoff is no number")}
        expect([999.4, 999.5, 2535.27, 9994.9, 9995.0, 18000].map(hz => cutoff.stringMapping.x(hz)))
            .toEqual([{value: "999", unit: "Hz"}, {value: "1.00", unit: "kHz"}, {value: "2.54", unit: "kHz"},
                {value: "9.99", unit: "kHz"}, {value: "10.0", unit: "kHz"}, {value: "18.0", unit: "kHz"}])
        expect(cutoff.stringMapping.y("2.54kHz")).toEqual({type: "explicit", value: 2540})
    })

    it("refuses a format or labels the field cannot show", () => {
        const describeOne = (field: AnyField<PointerTypes>) => {
            const graph = new BoxGraph(Option.None)
            graph.beginTransaction()
            const box = SchemaBox.create(graph, UUID.generate(), {type: "box", class: {name: "ParameterCheckTestBox", fields: {10: field}}})
            graph.endTransaction()
            return () => SchemaParameters.describe(box)
        }
        expect(describeOne({type: "float32", name: "key", pointerRules: Automatable, unit: "", constraints: "unipolar",
            parameter: {format: "note"}})).toThrow(/'note' is for integers/)
        expect(describeOne({type: "int32", name: "mix", pointerRules: Automatable, unit: "", constraints: {min: 0, max: 10},
            parameter: {format: "bipolar-percent"}})).toThrow(/is for floats/)
        expect(describeOne({type: "float32", name: "mix", pointerRules: Automatable, unit: "", constraints: {min: 0, max: 2, scaling: "linear"},
            parameter: {format: "bipolar-percent"}})).toThrow(/needs unipolar/)
        expect(describeOne({type: "float32", name: "rate", pointerRules: Automatable, unit: "", constraints: {min: 0, max: 3, scaling: "linear"},
            parameter: {labels: ["a", "b"]}})).toThrow(/2 labels need linear constraints from 0 to 1/)
    })

    it("shows a key as its note name and reads a typed name or number", () => {
        const graph = new BoxGraph(Option.None)
        graph.beginTransaction()
        const [key] = SchemaParameters.describe(SchemaBox.create(graph, UUID.generate(), {
            type: "box", class: {
                name: "ParameterNoteTestBox", fields: {
                    10: {
                        type: "int32", name: "key", pointerRules: Automatable, unit: "", value: 60,
                        constraints: {min: 0, max: 127}, parameter: {format: "note", script: "targetKey"}
                    }
                }
            }
        }))
        graph.endTransaction()
        if (key.type !== "number") {throw new Error("no number")}
        expect(key.stringMapping.x(60).value).toBe("C3")
        expect(key.stringMapping.x(0).value).toBe("C-2")
        expect(key.stringMapping.y("c3")).toEqual({type: "explicit", value: 60})
        expect(key.stringMapping.y("64")).toEqual({type: "explicit", value: 64})
        expect(key.stringMapping.y("H9").type).toBe("unknown")
    })

    it("steps a float through labels and shows a unipolar value as a bipolar percent", () => {
        const graph = new BoxGraph(Option.None)
        graph.beginTransaction()
        const [rate, symmetry] = SchemaParameters.describe(SchemaBox.create(graph, UUID.generate(), {
            type: "box", class: {
                name: "ParameterLabelsTestBox", fields: {
                    10: {
                        type: "float32", name: "rate", pointerRules: Automatable, unit: "",
                        constraints: {min: 0, max: 2, scaling: "linear"}, parameter: {labels: ["1/1", "1/2", "1/4"]}
                    },
                    11: {
                        type: "float32", name: "symmetry", pointerRules: Automatable, unit: "%",
                        constraints: "unipolar", parameter: {format: "bipolar-percent", fractionDigits: 1}
                    }
                }
            }
        }))
        graph.endTransaction()
        if (rate.type !== "number" || symmetry.type !== "number") {throw new Error("no numbers")}
        expect([0.0, 0.5, 1.0].map(unit => rate.valueMapping.y(unit))).toEqual([0, 1, 2])
        expect(rate.stringMapping.x(1)).toEqual({value: "1/2", unit: ""})
        expect(symmetry.stringMapping.x(0.25)).toEqual(StringMapping.percent({bipolar: true, fractionDigits: 1}).x(0.25))
        expect(symmetry.stringMapping.x(0.25).value).toBe("-50.0")
    })

    it("shows and types a number with metric prefixes", () => {
        const graph = new BoxGraph(Option.None)
        graph.beginTransaction()
        const [time] = SchemaParameters.describe(SchemaBox.create(graph, UUID.generate(), {
            type: "box", class: {
                name: "ParameterPrefixTestBox", fields: {
                    10: {
                        type: "float32", name: "time", pointerRules: Automatable, unit: "s",
                        constraints: {min: 0.001, max: 0.5, scaling: "exponential"}, parameter: {unitPrefix: true}
                    }
                }
            }
        }))
        graph.endTransaction()
        if (time.type !== "number") {throw new Error("time is no number")}
        expect(time.stringMapping.x(0.0224)).toEqual(StringMapping.numeric({unit: "s", unitPrefix: true, fractionDigits: 1}).x(0.0224))
        expect(time.stringMapping.x(0.0224).unit).toBe("ms")
        expect(time.stringMapping.y("22.4ms")).toEqual({type: "explicit", value: 0.0224})
    })

    it("maps the remaining constraint kinds and curves, skips reserved keys and open integers without a range", () => {
        const graph = new BoxGraph(Option.None)
        graph.beginTransaction()
        const descriptions = SchemaParameters.describe(SchemaBox.create(graph, UUID.generate(), {
            type: "box", class: {
                name: "ParameterKindsTestBox", fields: {
                    9: {type: "reserved", name: ""},
                    10: {type: "float32", name: "level", pointerRules: Automatable, constraints: "decibel", unit: "dB"},
                    11: {
                        type: "float32", name: "squared", pointerRules: Automatable, constraints: {min: 0, max: 100, scaling: "linear"},
                        unit: "", parameter: {curve: {type: "power", exponent: 2}}
                    },
                    12: {
                        type: "float32", name: "centered", pointerRules: Automatable, constraints: {min: 0, max: 100, scaling: "linear"},
                        unit: "", parameter: {curve: {type: "center", center: 10}}
                    },
                    13: {type: "int32", name: "open", pointerRules: Automatable, constraints: "any", unit: ""},
                    16: {
                        type: "int32", name: "seed", pointerRules: Automatable, constraints: "any", unit: "",
                        parameter: {range: {min: 0, max: 65535}}
                    },
                    14: {type: "int32", name: "rate", pointerRules: Automatable, constraints: {values: [1, 2, 4]}, unit: ""},
                    15: {
                        type: "int32", name: "mode", pointerRules: Automatable, constraints: {length: 2}, unit: "",
                        parameter: {labels: ["Off", "On"], unit: "x"}
                    }
                }
            }
        }))
        graph.endTransaction()
        const numbers = new Map(descriptions.flatMap(description => description.type === "number" ? [[description.name, description]] : []))
        expect(Array.from(numbers.keys())).toEqual(["Level", "Squared", "Centered", "Rate", "Mode", "Seed"])
        const at = (name: string, unit: number): number => numbers.get(name)?.valueMapping.y(unit) ?? NaN
        expect(at("Level", 1.0)).toBe(ValueMapping.DefaultDecibel.y(1.0))
        expect(at("Squared", 0.5)).toBe(ValueMapping.power(2, 0, 100).y(0.5))
        expect(at("Centered", 0.5)).toBeCloseTo(10)
        expect(at("Rate", 1.0)).toBe(4)
        expect(at("Seed", 1.0)).toBe(65535)
        expect(at("Seed", 0.5)).toBe(ValueMapping.linearInteger(0, 65535).y(0.5))
        expect(numbers.get("Mode")?.stringMapping.x(1)).toEqual(StringMapping.indices("x", ["Off", "On"]).x(1))
    })

    it("makes a parameter of every element of a list of automatable values, named by its number", () => {
        const graph = new BoxGraph(Option.None)
        graph.beginTransaction()
        const box = SchemaBox.create(graph, UUID.generate(), {
            type: "box", class: {
                name: "ParameterListTestBox", fields: {
                    10: {type: "array", name: "step-gains", length: 3, element: {type: "float32", name: "", pointerRules: Automatable,
                        constraints: "unipolar", unit: "", parameter: {reset: [0.25, 0.5, 0.75]}}},
                    11: {type: "array", name: "mutes", length: 2, element: {type: "boolean", name: "", pointerRules: Automatable,
                        parameter: {name: "Mute #"}}},
                    12: {type: "array", name: "plain", length: 2, element: {type: "float32", name: "", constraints: "unipolar", unit: ""}},
                    13: {type: "array", name: "grid", length: 2, element: {type: "array", name: "", length: 2,
                        element: {type: "boolean", name: "", pointerRules: Automatable}}}
                }
            }
        })
        const descriptions = SchemaParameters.describe(box)
        graph.endTransaction()
        expect(descriptions.map(({name}) => name)).toEqual(["Step Gains 1", "Step Gains 2", "Step Gains 3", "Mute 1", "Mute 2",
            "Grid 1 1", "Grid 1 2", "Grid 2 1", "Grid 2 2"])
        expect(descriptions.map(({reset}) => reset).slice(0, 3)).toEqual([0.25, 0.5, 0.75])
        expect(descriptions[1].field.address.fieldKeys).toEqual(new Int16Array([10, 1]))
    })
})
