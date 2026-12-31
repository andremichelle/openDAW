import {describe, expect, it} from "vitest"
import {asInstanceOf, Option, UUID} from "@opendaw/lib-std"
import {
    BooleanField,
    BoxGraph,
    DeviceFields,
    Float32Field,
    Int32Field,
    PointerField,
    SchemaRegistry,
    StringField
} from "@opendaw/lib-box"
import {AudioUnitBox, GrooveShuffleBox} from "@opendaw/studio-boxes"
import {Pointers} from "@opendaw/studio-enums"
import {PluginBoxes} from "./PluginBoxes"
import {PluginCatalogue} from "./PluginCatalogue"
import {PluginDevices} from "./PluginDevices"
import {PluginManifests} from "./PluginManifests"

SchemaRegistry.register({
    type: "box", tags: {type: "device", "device-type": "audio-effect"},
    class: {
        name: "acme.create:CreateDeviceBox", fields: {
            1: {type: "pointer", name: "host", pointerType: Pointers.AudioEffectHost, mandatory: true},
            2: {type: "int32", name: "index", constraints: "index", unit: ""}, 3: {type: "string", name: "label"},
            4: {type: "boolean", name: "enabled", value: true}, 5: {type: "boolean", name: "minimized", value: false},
            10: {type: "float32", name: "depth", value: 0.5, constraints: "unipolar", unit: ""},
            11: {type: "int32", name: "seed", value: 1, constraints: "any", unit: ""},
            12: {type: "boolean", name: "on", value: false},
            13: {type: "string", name: "mode", value: "a"},
            14: {type: "pointer", name: "groove", pointerType: Pointers.Groove, mandatory: false}
        }
    }
})

describe("PluginDevices.applyCreate", () => {
    const setup = () => {
        const graph = new BoxGraph(Option.None)
        graph.beginTransaction()
        const groove = GrooveShuffleBox.create(graph, UUID.generate())
        const box = PluginDevices.createEffect(graph, "acme.create:CreateDeviceBox", UUID.generate())
        return {graph, groove, box}
    }

    it("sets values, reset values, random integers and project boxes by field path", () => {
        const graph = new BoxGraph(Option.None)
        graph.beginTransaction()
        const groove = GrooveShuffleBox.create(graph, UUID.generate())
        const box = PluginDevices.createEffect(graph, "acme.create:CreateDeviceBox", UUID.generate(), device =>
            PluginDevices.applyCreate(device, {
                depth: {type: "init", value: 0.75}, seed: {type: "random", min: 10, max: 20}, on: true, mode: "b",
                groove: {type: "refer", target: "groove"}
            }, {groove}))
        graph.endTransaction()
        const depth = DeviceFields.typed(box, "depth", Float32Field)
        expect([depth.getValue(), depth.initValue]).toEqual([0.75, 0.75])
        const seed = DeviceFields.typed(box, "seed", Int32Field).getValue()
        expect(seed).toBeGreaterThanOrEqual(10)
        expect(seed).toBeLessThan(20)
        expect(DeviceFields.typed(box, "on", BooleanField).getValue()).toBe(true)
        expect(DeviceFields.typed(box, "mode", StringField).getValue()).toBe("b")
        expect(DeviceFields.typed(box, "groove", PointerField).targetVertex.unwrap("groove").box).toBe(groove)
    })

    it("refuses a value of the wrong kind, an unknown field and a target the host does not name", () => {
        const {box} = setup()
        expect(() => PluginDevices.applyCreate(box, {depth: "loud"}, {})).toThrow(/'depth' takes no string/)
        expect(() => PluginDevices.applyCreate(box, {volume: 1}, {})).toThrow(/no field 'volume'/)
        expect(() => PluginDevices.applyCreate(box, {groove: {type: "refer", target: "tempo"}}, {})).toThrow(/no project box 'tempo'/)
        expect(() => PluginDevices.applyCreate(box, {on: {type: "refer", target: "groove"}}, {groove: box})).toThrow(/is no pointer/)
    })
})

describe("PluginDevices with createBoxes", () => {
    const [DEVICE, PART] = ["acme.parts:PartsDeviceBox", "acme.parts:PartBox"]
    const schema = {
        type: "box", tags: {type: "device", "device-type": "audio-effect"},
        class: {name: DEVICE, fields: {
            1: {type: "pointer", name: "host", pointerType: "AudioEffectHost", mandatory: true},
            2: {type: "int32", name: "index", constraints: "index", unit: ""}, 3: {type: "string", name: "label"},
            4: {type: "boolean", name: "enabled", value: true}, 5: {type: "boolean", name: "minimized", value: false},
            10: {type: "field", name: "parts", pointerRules: {accepts: ["ModuleCollection"], mandatory: false}},
            11: {type: "pointer", name: "main", pointerType: "VoltageConnection", mandatory: false}
        }}
    }
    const part = {type: "box", class: {name: PART, fields: {
        1: {type: "pointer", name: "device", pointerType: "ModuleCollection", mandatory: true},
        2: {type: "int32", name: "index", constraints: "index", unit: ""},
        3: {type: "pointer", name: "next", pointerType: "VoltageConnection", mandatory: false},
        10: {type: "field", name: "slot", pointerRules: {accepts: ["VoltageConnection"], mandatory: false}}
    }}}
    const source = (createBoxes: unknown) => ({
        id: "acme.parts", key: "Parts", version: "1.0.0", kind: "audio-effect", name: "Parts", icon: "Waveform", brief: "Parts",
        description: "Has parts", manual: "", tags: ["utility"], boxType: DEVICE, module: "acme_parts.wasm", schema, boxes: [part], createBoxes,
        create: {main: {type: "refer", target: "first", field: "slot"}, label: "Parts"}
    })

    it("connects the boxes a device starts with by their ids", () => {
        const manifest = PluginManifests.parse(source([
            {box: PART, into: "parts", id: "first"},
            {box: PART, into: "parts", values: {next: {type: "refer", target: "first", field: "slot"}}}
        ]))
        ;[manifest.schema ?? {}, ...(manifest.boxes ?? [])].forEach(entry => SchemaRegistry.register(entry))
        PluginCatalogue.add(manifest, source(manifest.createBoxes))
        const graph = new BoxGraph(Option.None)
        graph.beginTransaction()
        const {audioEffects} = AudioUnitBox.create(graph, UUID.generate())
        const device = PluginDevices.createStockEffect(graph, DEVICE, audioEffects, 0, "", {})
        const [first, second] = PluginBoxes.collect(PluginBoxes.fieldAt(device, "parts"))
        const target = asInstanceOf(PluginBoxes.fieldAt(second, "next"), PointerField).targetVertex.unwrap("next")
        expect([target.box, target.address.fieldKeys[0]]).toEqual([first, 10])
        expect(asInstanceOf(PluginBoxes.fieldAt(device, "main"), PointerField).targetVertex.unwrap("main").box).toBe(first)
        expect(device.label.getValue()).toBe("Parts")
    })
    it.each([[{id: 3}], [{values: {next: {type: "refer", target: "first", field: 10}}}]])("refuses %j", entry =>
        expect(() => PluginManifests.parse(source([{box: PART, into: "parts", ...entry}]))).toThrow(/plugin.json/))
})
