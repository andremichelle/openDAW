import {describe, expect, it, vi} from "vitest"
import {asInstanceOf, Option, UUID} from "@opendaw/lib-std"
import {BoxEditing, BoxGraph, Field, PointerField, PrimitiveField, SchemaBox, SchemaRegistry} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {GrooveShuffleBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton} from "../project/ProjectSkeleton"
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
    it("copies the values of a device, not its name and state", () => {
        const [from, to] = [deviceOf(new BoxGraph(Option.None)), deviceOf(new BoxGraph(Option.None))]
        PluginPresets.apply(from, file, low)
        PluginDevices.applyCreate(from, {wheel: 0.2, label: "Other", enabled: true}, {})
        PluginPresets.copy(from, to)
        expect(["depth", "gain", "steps.1.on"].map(path => valueOf(to, path))).toEqual([0.5, Number.NEGATIVE_INFINITY, false])
        expect(["wheel", "label", "enabled"].map(path => valueOf(to, path))).toEqual([expect.closeTo(0.2), "Mine", false])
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
    it("steps in the order of the menu, no further than its ends", () => {
        const box = deviceOf(new BoxGraph(Option.None))
        const walk = (direction: -1 | 1, count: number): ReadonlyArray<string> => {
            const state: { chosen?: PluginPreset } = {}
            return Array.from({length: count}, () => {
                state.chosen = PluginPresets.step(box, file, state.chosen, direction).unwrap()
                PluginPresets.apply(box, file, state.chosen)
                return state.chosen.name
            })
        }
        expect(PluginPresets.step(box, file, undefined, -1).isEmpty()).toBe(true)
        expect(walk(1, 4)).toEqual(["Low", "Lower", "High", "Loose"])
        expect(PluginPresets.step(box, file, loose, 1).isEmpty()).toBe(true)
        expect(walk(-1, 3)).toEqual(["High", "Lower", "Low"])
        expect(PluginPresets.step(box, file, undefined, -1).isEmpty()).toBe(true)
        expect(PluginPresets.step(box, {presets: []}, undefined, 1).isEmpty()).toBe(true)
    })
    it("refuses a file of another shape", () => {
        expect(() => PluginPresets.parse([])).toThrow(/needs a list 'presets'/)
        expect(() => PluginPresets.parse({presets: [{values: {}}]})).toThrow(/Preset 1 has no name/)
        expect(() => PluginPresets.parse({presets: [{name: "A"}]})).toThrow(/has no values/)
        expect(() => PluginPresets.parse({presets: [{name: "A", values: {depth: null}}]})).toThrow(/'depth' is no value/)
        expect(() => PluginPresets.parse({keep: "wheel", presets: []})).toThrow(/'keep' must list/)
    })
})

describe("PluginPresets with boxes", () => {
    const [LANES, LANE, LINK] = ["LanesDeviceBox", "LaneBox", "LinkBox"].map(name => `acme.lanes:${name}`)
    const hub = (name: string) => ({type: "field", name, pointerRules: {accepts: [Pointers.ModuleCollection], mandatory: false}})
    const child = {1: {type: "pointer", name: "device", pointerType: Pointers.ModuleCollection, mandatory: true}, 2: {type: "int32", name: "index", constraints: "index", unit: ""}}
    SchemaRegistry.register({
        type: "box", tags: {type: "device", "device-type": "audio-effect"},
        class: {name: LANES, fields: {
            1: {type: "pointer", name: "host", pointerType: Pointers.AudioEffectHost, mandatory: true},
            2: {type: "int32", name: "index", constraints: "index", unit: ""}, 3: {type: "string", name: "label"},
            4: {type: "boolean", name: "enabled", value: true}, 5: {type: "boolean", name: "minimized", value: false},
            10: {type: "float32", name: "depth", value: 0.5, constraints: "unipolar", unit: ""}, 11: hub("lanes"), 12: hub("links"),
            13: {type: "pointer", name: "main", pointerType: Pointers.VoltageConnection, mandatory: false}
        }}
    })
    SchemaRegistry.register({type: "box", class: {name: LANE, fields: {
        ...child, 3: {type: "float32", name: "level", value: 0.7, constraints: "unipolar", unit: ""},
        4: {type: "bytes", name: "data"}, 5: {type: "pointer", name: "groove", pointerType: Pointers.Groove, mandatory: false},
        10: {type: "field", name: "slot", pointerRules: {accepts: [Pointers.VoltageConnection], mandatory: false}}
    }}})
    SchemaRegistry.register({type: "box", class: {name: LINK, fields: {
        ...child, 3: {type: "pointer", name: "target", pointerType: Pointers.VoltageConnection, mandatory: true}
    }}})
    const [device, a, b, link] = Array.from({length: 4}, () => UUID.toString(UUID.generate()))
    const lane = (index: number, fields: object = {}) => ({name: LANE, fields: {1: `${device}/11`, 2: index, ...fields}})
    const file = PluginPresets.parse({presets: [
        {name: "Two", values: {depth: 0.1}, boxes: {[a]: lane(0), [b]: lane(1, {3: 0.2}), [link]: {name: LINK, fields: {1: `${device}/12`, 2: 0, 3: `${b}/10`}}}},
        {name: "One", values: {depth: 0.1}, boxes: {[a]: lane(0)}},
        {name: "Depth", values: {depth: 0.9}}
    ]})
    const [two, one, depth] = file.presets
    const create = (graph: BoxGraph): SchemaBox => {
        graph.beginTransaction()
        return PluginDevices.createEffect(graph, LANES, UUID.generate())
    }
    const list = (box: SchemaBox, field: string) => PluginBoxes.collect(PluginBoxes.fieldAt(box, field))
    const now = (box: SchemaBox) => PluginPresets.current(box, file, undefined).map(({preset: {name}, changed}) => [name, changed]).unwrapOrUndefined()

    it("puts new boxes in the place of the old ones, pointers among them follow", () => {
        const box = create(new BoxGraph(Option.None))
        PluginPresets.apply(box, file, two)
        const [first, second] = list(box, "lanes")
        expect([first, second].map(lane => valueOf(lane, "level"))).toEqual([expect.closeTo(0.7), expect.closeTo(0.2)])
        expect(asInstanceOf(PluginBoxes.fieldAt(list(box, "links")[0], "target"), PointerField).targetVertex.unwrap("target").box).toBe(second)
        PluginPresets.apply(box, file, two)
        expect([list(box, "lanes").length, list(box, "links").length, list(box, "lanes").includes(first)]).toEqual([2, 1, false])
        PluginPresets.apply(box, file, one)
        expect([list(box, "lanes").length, list(box, "links").length]).toEqual([1, 0])
    })
    it("leaves the boxes alone when a preset has none", () => {
        const box = create(new BoxGraph(Option.None))
        PluginPresets.apply(box, file, two)
        const before = list(box, "lanes")
        PluginPresets.apply(box, file, depth)
        expect(list(box, "lanes")).toEqual(before)
        expect(now(box)).toEqual(["Depth", false])
    })
    it("tells the preset by its boxes, whatever their ids", () => {
        const box = create(new BoxGraph(Option.None))
        PluginPresets.apply(box, file, two)
        expect(now(box)).toEqual(["Two", false])
        asInstanceOf(PluginBoxes.fieldAt(list(box, "links")[0], "target"), PointerField).refer(PluginBoxes.fieldAt(list(box, "lanes")[0], "slot"))
        expect(now(box)).toBeUndefined()
        PluginPresets.apply(box, file, one)
        expect(now(box)).toEqual(["One", false])
    })
    it("copies the boxes of another device", () => {
        const [from, to] = [create(new BoxGraph(Option.None)), create(new BoxGraph(Option.None))]
        PluginPresets.apply(from, file, two)
        PluginPresets.apply(to, file, one)
        PluginPresets.copy(from, to)
        expect([now(to), list(to, "lanes").length, list(from, "lanes").length]).toEqual([["Two", false], 2, 2])
    })
    it.each([["another plugin", "acme.presets:LaneBox"], ["the device itself", LANES], ["the project", "AudioUnitBox"]])("refuses a box of %s", (_, name) => {
        const box = create(new BoxGraph(Option.None))
        const bad = PluginPresets.parse({presets: [{name: "Bad", values: {}, boxes: {[a]: {name, fields: {}}}}]})
        PluginPresets.apply(box, file, two)
        expect(() => PluginPresets.apply(box, bad, bad.presets[0])).toThrow(/is no other box of/)
        expect(list(box, "lanes").length).toBe(2)
    })
    it("refuses a pointer of the wrong type and leaves the project as it was", () => {
        const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        const editing = new BoxEditing(boxGraph)
        const box = editing.modify(() => {
            const box = PluginDevices.createEffect(boxGraph, LANES, UUID.generate(), box => box.host.refer(primaryAudioUnitBox.audioEffects))
            PluginPresets.apply(box, file, two)
            return box
        }).unwrap("box")
        const before = Array.from(boxGraph.checksum())
        const bad = PluginPresets.parse({presets: [{name: "Bad", values: {}, boxes: {[a]: lane(0, {5: device})}}]})
        expect(() => editing.modify(() => PluginPresets.apply(box, bad, bad.presets[0]))).toThrow(/does not satisfy/)
        expect([Array.from(boxGraph.checksum()), now(box)]).toEqual([before, ["Two", false]])
    })
    it.each([["a field that is not there", lane(0, {99: 1})], ["a foreign box", {name: "other:Box", fields: {}}]])
    ("keeps telling the preset when another one has %s", (_, entry) => {
        const box = create(new BoxGraph(Option.None))
        PluginPresets.apply(box, file, one)
        const mixed = PluginPresets.parse({presets: [{name: "Bad", values: {depth: 0.1}, boxes: {[a]: entry}}, {...one, name: "Good"}]})
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
        expect(PluginPresets.current(box, mixed, undefined).map(({preset: {name}}) => name).unwrap()).toBe("Good")
        PluginPresets.current(box, mixed, undefined)
        expect(warn).toHaveBeenCalledTimes(1)
        warn.mockRestore()
    })
    it("compares bytes by their content", () => {
        const bytes = PluginPresets.parse({presets: [1, 2].map(end => ({name: `Bytes ${end}`, values: {}, boxes: {[a]: lane(0, {4: [7, end]})}}))})
        const box = create(new BoxGraph(Option.None))
        PluginPresets.apply(box, bytes, bytes.presets[1])
        expect(PluginPresets.current(box, bytes, undefined).map(({preset: {name}, changed}) => [name, changed]).unwrap()).toEqual(["Bytes 2", false])
    })
    it("is self-contained without pointers that leave the plugin", () => {
        const graph = new BoxGraph(Option.None)
        const box = create(graph)
        PluginPresets.apply(box, file, two)
        const [first] = list(box, "lanes")
        expect(PluginPresets.isSelfContained(box, list(box, "lanes"))).toBe(true)
        const groove = asInstanceOf(PluginBoxes.fieldAt(first, "groove"), PointerField)
        groove.refer(GrooveShuffleBox.create(graph, UUID.generate()))
        expect(PluginPresets.isSelfContained(box, [])).toBe(false)
        groove.defer()
        asInstanceOf(PluginBoxes.fieldAt(box, "main"), PointerField).refer(PluginBoxes.fieldAt(first, "slot"))
        expect(PluginPresets.isSelfContained(box, [])).toBe(true)
    })
    it("points the device at a box of the preset, a copy at the copy of its box", () => {
        const mainOf = (box: SchemaBox) => asInstanceOf(PluginBoxes.fieldAt(box, "main"), PointerField).targetVertex.mapOr(({box}) => box, null)
        const preset = {...two, pointers: {main: `${b}/10`}}
        const [box, other] = [create(new BoxGraph(Option.None)), create(new BoxGraph(Option.None))]
        PluginPresets.apply(box, file, preset)
        expect(mainOf(box)).toBe(list(box, "lanes")[1])
        PluginPresets.copy(box, other)
        expect(mainOf(other)).toBe(list(other, "lanes")[1])
        PluginPresets.apply(box, file, one)
        expect(mainOf(box)).toBeNull()
        expect(() => PluginPresets.apply(box, file, {...one, pointers: {main: `${b}/10`}})).toThrow(/no box of the preset/)
        expect(() => PluginPresets.parse({presets: [{name: "A", values: {}, pointers: {main: 3}}]})).toThrow(/'pointers' must hold/)
    })
})
