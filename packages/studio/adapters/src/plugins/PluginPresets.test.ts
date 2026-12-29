import {describe, expect, it} from "vitest"
import {asInstanceOf, Option, UUID} from "@opendaw/lib-std"
import {BoxGraph, Field, PrimitiveField, SchemaBox, SchemaRegistry} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {PluginBoxes} from "./PluginBoxes"
import {PluginDevices} from "./PluginDevices"
import {PluginPreset, PluginPresets} from "./PluginPresets"

const NAME = "acme.presets:PresetsDeviceBox"

SchemaRegistry.register({
    type: "box", tags: {type: "device", "device-type": "audio-effect"},
    class: {
        name: NAME, fields: {
            1: {type: "pointer", name: "host", pointerType: Pointers.AudioEffectHost, mandatory: true},
            2: {type: "int32", name: "index", constraints: "index", unit: ""}, 3: {type: "string", name: "label"},
            4: {type: "boolean", name: "enabled", value: true}, 5: {type: "boolean", name: "minimized", value: false},
            10: {type: "float32", name: "depth", value: 0.5, constraints: "unipolar", unit: ""},
            11: {type: "float32", name: "gain", value: -6, constraints: "decibel", unit: "dB"},
            12: {type: "float32", name: "wheel", value: 0, constraints: "unipolar", unit: ""},
            13: {type: "int32", name: "old", value: 3, constraints: "any", unit: "", deprecated: true},
            14: {
                type: "array", name: "steps", length: 2, element: {
                    type: "object", class: {name: "Step", fields: {1: {type: "boolean", name: "on", value: true}}}
                }
            },
            15: {type: "pointer", name: "groove", pointerType: Pointers.Groove, mandatory: false}
        }
    }
})

const deviceOf = (graph: BoxGraph): SchemaBox => {
    graph.beginTransaction()
    return PluginDevices.createEffect(graph, NAME, UUID.generate(), box =>
        PluginDevices.applyCreate(box, {depth: {type: "init", value: 0.9}, wheel: 0.7, label: "Mine", enabled: false}, {}))
}
const valueOf = (box: SchemaBox, path: string): unknown => {
    const field: Field = PluginBoxes.fieldAt(box, path)
    return asInstanceOf(field, PrimitiveField).getValue()
}

describe("PluginPresets", () => {
    const file = PluginPresets.parse({
        license: "CC0-1.0", keep: ["wheel"], presets: [
            {name: "Loose", values: {}},
            {name: "Low", group: "Basses", author: "Ada", values: {gain: "-Infinity", "steps.1.on": false}},
            {name: "High", group: "Leads", values: {depth: 0.25}},
            {name: "Lower", group: "Basses", values: {depth: 0.1}}
        ]
    })
    const [loose, low, high] = file.presets

    it("groups in the order of the file", () => {
        expect(PluginPresets.groups(file).map(({name, presets}) => [name, presets.map(preset => preset.name)]))
            .toEqual([["Basses", ["Low", "Lower"]], ["Leads", ["High"]]])
        expect(PluginPresets.ungrouped(file)).toEqual([loose])
    })
    it("sets its values and the schema's defaults, keeps the device's name, state and what the file names", () => {
        const box = deviceOf(new BoxGraph(Option.None))
        PluginPresets.apply(box, file, low)
        expect(["depth", "gain", "steps.0.on", "steps.1.on"].map(path => valueOf(box, path))).toEqual([0.5, Number.NEGATIVE_INFINITY, true, false])
        expect(["wheel", "label", "enabled"].map(path => valueOf(box, path))).toEqual([expect.closeTo(0.7), "Mine", false])
        PluginPresets.apply(box, file, high)
        expect(["depth", "gain", "steps.1.on"].map(path => valueOf(box, path))).toEqual([0.25, -6, true])
    })
    it("refuses values it does not set before it changes anything", () => {
        const box = deviceOf(new BoxGraph(Option.None))
        for (const path of ["label", "wheel", "old", "groove", "nothing"]) {
            expect(() => PluginPresets.apply(box, file, {name: "Bad", values: {depth: 0.2, [path]: 1}}), path).toThrow(/is no value a preset sets/)
        }
        expect(valueOf(box, "depth")).toBeCloseTo(0.9)
    })
    it("tells which preset the device has, and that it was changed", () => {
        const box = deviceOf(new BoxGraph(Option.None))
        const now = (chosen?: PluginPreset) => PluginPresets.current(box, file, chosen).map(({preset: {name}, changed}) => [name, changed]).unwrapOrUndefined()
        expect(now()).toBeUndefined()
        PluginPresets.apply(box, file, low)
        expect(now()).toEqual(["Low", false])
        expect(now(high)).toEqual(["Low", false])
        PluginPresets.apply(box, file, file.presets[3])
        expect(now()).toEqual(["Lower", false])
        asInstanceOf(PluginBoxes.fieldAt(box, "wheel"), PrimitiveField).setValue(0.1)
        expect(now()).toEqual(["Lower", false])
        asInstanceOf(PluginBoxes.fieldAt(box, "depth"), PrimitiveField).setValue(0.2)
        expect(now()).toBeUndefined()
        expect(now(low)).toEqual(["Low", true])
        const twin = {...file, presets: [loose, {...loose, name: "Twin"}]}
        PluginPresets.apply(box, twin, twin.presets[1])
        expect(PluginPresets.current(box, twin, twin.presets[1]).unwrap().preset.name).toBe("Twin")
    })
    it("steps in the order of the menu, round at the ends", () => {
        const box = deviceOf(new BoxGraph(Option.None))
        const walk = (direction: -1 | 1, count: number): ReadonlyArray<string> => {
            const state: { chosen?: PluginPreset } = {}
            return Array.from({length: count}, () => {
                state.chosen = PluginPresets.step(box, file, state.chosen, direction).unwrap()
                PluginPresets.apply(box, file, state.chosen)
                return state.chosen.name
            })
        }
        expect(walk(1, 5)).toEqual(["Low", "Lower", "High", "Loose", "Low"])
        expect(walk(-1, 4)).toEqual(["Loose", "High", "Lower", "Low"])
        expect(PluginPresets.step(box, {presets: []}, undefined, 1).isEmpty()).toBe(true)
        expect(PluginPresets.step(deviceOf(new BoxGraph(Option.None)), file, undefined, -1).unwrap()).toBe(loose)
    })
    it("takes some fields of several presets", () => {
        const box = deviceOf(new BoxGraph(Option.None))
        // in the order of the menu: Low, Lower, High, Loose
        PluginPresets.mix(box, file, [{index: 0, paths: ["gain"]}, {index: 2, paths: ["depth"]}, {index: 3, paths: ["steps.1.on"]}])
        expect(["gain", "depth", "steps.1.on"].map(path => valueOf(box, path))).toEqual([Number.NEGATIVE_INFINITY, 0.25, true])
        expect(() => PluginPresets.mix(box, file, [{index: 9, paths: []}])).toThrow(/no preset 9/)
        expect(() => PluginPresets.mix(box, file, [{index: 0, paths: ["depth"]}, {index: 0, paths: ["wheel"]}])).toThrow(/'wheel' is no value/)
        expect(valueOf(box, "depth")).toBe(0.25)
    })
    it("refuses a file of another shape", () => {
        expect(() => PluginPresets.parse([])).toThrow(/needs a list 'presets'/)
        expect(() => PluginPresets.parse({presets: [{values: {}}]})).toThrow(/Preset 1 has no name/)
        expect(() => PluginPresets.parse({presets: [{name: "A"}]})).toThrow(/has no values/)
        expect(() => PluginPresets.parse({presets: [{name: "A", values: {depth: null}}]})).toThrow(/'depth' is no value/)
        expect(() => PluginPresets.parse({keep: "wheel", presets: []})).toThrow(/'keep' must list/)
    })
})
