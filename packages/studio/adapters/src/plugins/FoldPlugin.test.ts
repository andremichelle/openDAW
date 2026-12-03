// Fold is the first stock device that became a plugin (plans/opendaw-plugins.md, step 7): its box is built from the
// catalogue's copy of crates/stock-devices/device-fold/schema.json. The fixtures were written by the generated class
// before it was deleted: the box and a whole project must read and write the same bytes and checksums as before, the
// automation of its drive must still point into it, and its parameters must map and display as its old adapter did.
// The project fixture lost RootBox field 120 (plugins), which existed only on this branch (decision 13).
import {describe, expect, it} from "vitest"
import {readFileSync} from "node:fs"
import {ByteArrayInput, Option, panic, StringMapping, UUID, ValueMapping} from "@opendaw/lib-std"
import {BoxGraph, DeviceFields, DeviceSchemaBox, EffectDeviceSchemaBox, Float32Field, GraphBytes, InstrumentDeviceSchemaBox, Int32Field, SchemaRegistry} from "@opendaw/lib-box"
import {BoxIO, TrackBox} from "@opendaw/studio-boxes"
import {Pointers} from "@opendaw/studio-enums"
import {PluginCatalogue} from "./PluginCatalogue"
import {PluginDevices} from "./PluginDevices"
import {ProjectSkeleton} from "../project/ProjectSkeleton"
import {SchemaParameters} from "../devices/plugins/SchemaParameters"
import {PluginAudioEffectAdapter} from "../devices/plugins/PluginAudioEffectAdapter"
import {BoxAdaptersContext} from "../BoxAdaptersContext"
import {BoxAdapters} from "../BoxAdapters"
import {ParameterFieldAdapters} from "../ParameterFieldAdapters"
import {checkManifest, checkUnique, checkVersion, pointerNumbers, renderStockPlugins, schemasOf} from "../../scripts/stock-plugins"
import {mkdtempSync, writeFileSync} from "node:fs"
import {tmpdir} from "node:os"
import * as path from "node:path"

const fixture = (name: string): Buffer => readFileSync(new URL(`./fixtures/${name}`, import.meta.url))
const hex = (bytes: Uint8Array): string => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("")
const fromHex = (text: string): Uint8Array => new Uint8Array(text.match(/../g)?.map(pair => parseInt(pair, 16)) ?? [])

type BoxFixture = { uuid: string, bytes: string, checksum: string }
const boxes: { edited: BoxFixture, defaults: BoxFixture } = JSON.parse(fixture("FoldDeviceBox.json").toString("utf8"))

// as the fixture script: a graph that builds the box alone, without the host a project gives it
const graphOf = (): BoxGraph<BoxIO.TypeMap> => new BoxGraph<BoxIO.TypeMap>(Option.None)

const createFold = (graph: BoxGraph, uuid: string, edit: (box: EffectDeviceSchemaBox) => void = () => {}): EffectDeviceSchemaBox => {
    graph.beginTransaction()
    const box = PluginDevices.createEffect(graph, "FoldDeviceBox", UUID.parse(uuid), edit)
    graph.endTransaction()
    return box
}

describe("Fold as a plugin", () => {
    it("knows the schema from the catalogue and builds a device box from it", () => {
        expect(SchemaRegistry.find("FoldDeviceBox").nonEmpty()).toBe(true)
        expect(BoxIO.names).not.toContain("FoldDeviceBox")
        const box = createFold(graphOf(), boxes.defaults.uuid)
        expect(box).toBeInstanceOf(DeviceSchemaBox)
        expect(box.tags.deviceType).toBe("audio-effect")
    })

    it("writes the default box as the generated class did", () => {
        const graph = graphOf()
        const box = createFold(graph, boxes.defaults.uuid)
        expect(hex(new Uint8Array(box.toArrayBuffer()))).toBe(boxes.defaults.bytes)
        expect(hex(new Uint8Array(graph.checksum()))).toBe(boxes.defaults.checksum)
    })

    it("reads an edited box of the generated class and writes it back unchanged", () => {
        const graph = graphOf()
        const box = createFold(graph, boxes.edited.uuid)
        graph.beginTransaction()
        box.read(new ByteArrayInput(fromHex(boxes.edited.bytes).buffer))
        graph.endTransaction()
        expect(box.label.getValue()).toBe("Fold Fixture")
        expect(box.index.getValue()).toBe(3)
        expect(box.enabled.getValue()).toBe(false)
        expect(box.minimized.getValue()).toBe(true)
        expect(DeviceFields.typed(box, "drive", Float32Field).getValue()).toBe(17.25)
        expect(DeviceFields.typed(box, "overSampling", Int32Field).getValue()).toBe(2)
        expect(DeviceFields.typed(box, "volume", Float32Field).getValue()).toBe(-6.5)
        expect(hex(new Uint8Array(box.toArrayBuffer()))).toBe(boxes.edited.bytes)
        expect(hex(new Uint8Array(graph.checksum()))).toBe(boxes.edited.checksum)
    })

    it("opens a project saved with the generated class, its automation still targets the drive", () => {
        const bytes = fixture("FoldProject.od")
        const {boxGraph} = ProjectSkeleton.decode(new Uint8Array(bytes).buffer)
        expect(hex(new Uint8Array(boxGraph.checksum()))).toBe(fixture("FoldProject.checksum").toString("utf8").trim())
        const fold = boxGraph.findBox(UUID.parse("6f0a1d2c-3b4e-4f5a-8b6c-7d8e9f0a1b2c")).unwrap("fold")
        expect(fold).toBeInstanceOf(DeviceSchemaBox)
        if (!(fold instanceof DeviceSchemaBox)) {return}
        expect(DeviceFields.typed(fold, "drive", Float32Field).getValue()).toBe(12.5)
        expect(DeviceFields.typed(fold, "overSampling", Int32Field).getValue()).toBe(1)
        expect(DeviceFields.typed(fold, "volume", Float32Field).getValue()).toBe(-3.0)
        expect(fold.host.targetVertex.nonEmpty()).toBe(true)
        const track = boxGraph.findBox(UUID.parse("0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e")).unwrap("track")
        expect(track).toBeInstanceOf(TrackBox)
        if (!(track instanceof TrackBox)) {return}
        expect(track.target.targetVertex.unwrap("target")).toBe(DeviceFields.typed(fold, "drive", Float32Field))
        // a graph's own bytes carry the process wide creation index of each box, the fields of each box are compared
        const saved = GraphBytes.entries(ProjectSkeleton.graphChunk(new Uint8Array(bytes).buffer))
        expect(saved.length).toBe(boxGraph.boxes().length)
        saved.forEach(({name, uuid, fieldBytes}) => {
            const box = boxGraph.findBox(uuid).unwrap(name)
            expect(box.name).toBe(name)
            expect(Array.from(new Int8Array(box.toArrayBuffer())), name).toEqual(Array.from(fieldBytes))
        })
    })

    it("maps and shows its parameters as the old adapter did", () => {
        const box = createFold(graphOf(), boxes.defaults.uuid)
        const descriptions = SchemaParameters.describe(box)
        expect(descriptions.map(({name}) => name)).toEqual(["Drive", "Volume"])
        const expected = {Drive: ValueMapping.linear(0.0, 30.0), Volume: ValueMapping.linear(-18.0, 0.0)}
        descriptions.forEach(description => {
            if (description.type !== "number") {return panic(`${description.name} is no number`)}
            const mapping = description.name === "Drive" ? expected.Drive : expected.Volume
            for (const unit of [0.0, 0.1, 0.25, 0.5, 0.75, 0.9, 1.0]) {
                const value = description.valueMapping.y(unit)
                expect(value).toBe(mapping.y(unit))
                expect(description.valueMapping.x(value)).toBe(mapping.x(value))
                expect(description.stringMapping.x(value)).toEqual(StringMapping.decible.x(value))
            }
        })
        expect(descriptions.map(description => description.type === "number" ? description.anchor : undefined)).toEqual([0, 1])
    })

    it("has the old adapter's manual, common fields and parameters by name", () => {
        const graph = graphOf()
        const box = createFold(graph, boxes.defaults.uuid)
        const parameterFieldAdapters = new ParameterFieldAdapters()
        const context: BoxAdaptersContext = {
            get boxGraph() {return graph},
            get boxAdapters() {return adapters},
            get sampleManager() {return panic("unused")},
            get soundfontManager() {return panic("unused")},
            get rootBoxAdapter() {return panic("unused")},
            get timelineBoxAdapter() {return panic("unused")},
            get liveStreamReceiver() {return panic("unused")},
            get liveStreamBroadcaster() {return panic("unused")},
            get clipSequencing() {return panic("unused")},
            get parameterFieldAdapters() {return parameterFieldAdapters},
            get tempoMap() {return panic("unused")},
            get isMainThread() {return true},
            get isAudioContext() {return false},
            terminate: () => {}
        }
        const adapters = new BoxAdapters(context)
        const adapter = new PluginAudioEffectAdapter(context, box)
        expect(adapter.manualUrl).toBe("manuals/devices/audio/fold")
        expect(adapter.labelField).toBe(box.label)
        expect(adapter.indexField).toBe(box.index)
        expect(SchemaParameters.knob(adapter.parameters, "drive").field).toBe(DeviceFields.typed(box, "drive", Float32Field))
        expect(SchemaParameters.knob(adapter.parameters, "volume").name).toBe("Volume")
        expect(() => SchemaParameters.knob(adapter.parameters, "overSampling")).toThrow(/overSampling/)
        expect(() => SchemaParameters.toggle(adapter.parameters, "drive")).toThrow(/drive/)
        adapter.terminate()
        adapters.terminate()
    })
})

describe("Fold's version", () => {
    it("is 1.0.0 in the catalogue", () => {
        expect(PluginCatalogue.byKey("Fold").unwrap("fold").version).toBe("1.0.0")
    })

    it("needs a version major.minor.patch for a plugin with a schema", () => {
        expect(() => checkVersion("ok.json", "1.0.0")).not.toThrow()
        expect(() => checkVersion("ok.json", "12.4.30")).not.toThrow()
        expect(() => checkVersion("v.json", undefined)).toThrow(/v.json: a plugin with a schema needs a version major.minor.patch, not 'undefined'/)
        expect(() => checkVersion("v.json", "1.0")).toThrow(/not '1.0'/)
        expect(() => checkVersion("v.json", 1)).toThrow(/not '1'/)
    })
})

describe("the stock catalogue's schema copies", () => {
    it("turns pointer names into their numbers", () => {
        expect(pointerNumbers("test", {pointerType: "Automation", pointerRules: {accepts: ["Modulation", "MIDIControl"]}}))
            .toEqual({pointerType: Pointers.Automation, pointerRules: {accepts: [Pointers.Modulation, Pointers.MIDIControl]}})
    })

    it("refuses an unknown pointer name and a pointer number, keeps every other list", () => {
        expect(() => pointerNumbers("test.json", {pointerType: "NoSuchPointer"})).toThrow(/test.json: unknown pointer type 'NoSuchPointer'/)
        expect(() => pointerNumbers("test.json", {accepts: [Pointers.Automation]})).toThrow(/unknown pointer type '9'/)
        expect(pointerNumbers("test.json", {parameter: {labels: ["2x", "4x"]}})).toEqual({parameter: {labels: ["2x", "4x"]}})
    })

    it("refuses two plugins with the same id, key, box type or module", () => {
        const plugin = (file: string, id: string, key: string) => ({file, manifest: {id, key, boxType: `${key}Box`, module: `${key}.wasm`}})
        expect(() => checkUnique([plugin("a.json", "a", "A"), plugin("b.json", "b", "B")])).not.toThrow()
        expect(() => checkUnique([plugin("a.json", "a", "A"), plugin("b.json", "a", "B")])).toThrow(/b.json: duplicate id 'a'/)
        expect(() => checkUnique([plugin("a.json", "a", "A"), plugin("b.json", "b", "A")])).toThrow(/b.json: duplicate key 'A'/)
    })

    it("copies a schema.json next to its plugin.json: the device box and the plugin's other boxes", () => {
        const folder = mkdtempSync(path.join(tmpdir(), "stock-plugin-"))
        const manifest = path.join(folder, "plugin.json")
        const box = (name: string) => ({
            type: "box", class: {name, fields: {1: {type: "pointer", name: "host", pointerType: "AudioEffectHost", mandatory: true}}}
        })
        const write = (value: unknown) => writeFileSync(path.join(folder, "schema.json"), JSON.stringify(value))
        expect(schemasOf(manifest, "TestDeviceBox")).toBeUndefined()
        write([box("TestDeviceBox")])
        const single = schemasOf(manifest, "TestDeviceBox")
        expect(JSON.stringify(single?.schema)).toContain(`"pointerType":${Pointers.AudioEffectHost}`)
        expect(single?.boxes).toEqual([])
        write([box("TestLaneBox"), box("TestDeviceBox")])
        const both = schemasOf(manifest, "TestDeviceBox")
        expect(Reflect.get(Object(both?.schema).class, "name")).toBe("TestDeviceBox")
        expect(both?.boxes.map(each => Reflect.get(Object(each).class, "name"))).toEqual(["TestLaneBox"])
        expect(() => schemasOf(manifest, "OtherDeviceBox")).toThrow(/declares no 'OtherDeviceBox', the manifest's box type/)
        write(box("TestDeviceBox"))
        expect(() => schemasOf(manifest, "TestDeviceBox")).toThrow(/must be a list of box schemas/)
        write([])
        expect(() => schemasOf(manifest, "TestDeviceBox")).toThrow(/must be a list of box schemas/)
        write([{type: "box"}])
        expect(() => schemasOf(manifest, "TestDeviceBox")).toThrow(/box 0 has no class name/)
        write([box("TestDeviceBox"), box("TestDeviceBox")])
        expect(() => schemasOf(manifest, "TestDeviceBox")).toThrow(/declares 'TestDeviceBox' twice/)
    })

    it("checks a manifest's kind and worker modules", () => {
        expect(() => checkManifest("ok.json", {kind: "audio-effect", workers: ["convolver_worker.wasm"]})).not.toThrow()
        expect(() => checkManifest("ok.json", {kind: "instrument"})).not.toThrow()
        expect(() => checkManifest("kind.json", {kind: "utility"})).toThrow(/kind.json: unknown kind 'utility'/)
        expect(() => checkManifest("ok.json", {kind: "midi-effect", script: "script.js"})).not.toThrow()
        expect(() => checkManifest("script.json", {kind: "midi-effect", script: "script.ts"})).toThrow(/script must be a .js file/)
        expect(() => checkManifest("script.json", {kind: "midi-effect", script: 7})).toThrow(/script must be a .js file/)
        expect(() => checkManifest("ok.json", {kind: "midi-effect", migrate: "migrate.js"})).not.toThrow()
        expect(() => checkManifest("migrate.json", {kind: "midi-effect", migrate: "migrate.ts"})).toThrow(/migrate must be a .js file/)
        expect(() => checkManifest("ok.json", {kind: "midi-effect", shortcuts: {"delete-lane": {code: "DeleteAction", description: "Delete", shift: false}}})).not.toThrow()
        expect(() => checkManifest("keys.json", {kind: "midi-effect", shortcuts: {x: {code: 3, description: "x"}}})).toThrow(/shortcuts must map ids/)
        expect(() => checkManifest("keys.json", {kind: "midi-effect", shortcuts: {x: {code: "KeyA", description: "x", ctrl: 1}}})).toThrow(/shortcuts must map ids/)
        expect(() => checkManifest("keys.json", {kind: "midi-effect", shortcuts: []})).toThrow(/shortcuts must map ids/)
        expect(() => checkManifest("workers.json", {kind: "midi-effect", workers: ["worker.js"]})).toThrow(/list of .wasm files/)
        expect(() => checkManifest("workers.json", {kind: "midi-effect", workers: "worker.wasm"})).toThrow(/list of .wasm files/)
    })

    it("renders the catalogue the studio ships", () => {
        expect(readFileSync(new URL("./StockPlugins.ts", import.meta.url), "utf8")).toBe(renderStockPlugins())
    })

    it("names the box type a device is created for when no schema is known", () => {
        expect(() => PluginDevices.createEffect(graphOf(), "NoSuchDeviceBox", UUID.generate())).toThrow(/NoSuchDeviceBox/)
    })

    it("builds an instrument with its icon and refuses a box type of the other kind", () => {
        SchemaRegistry.register({
            type: "box", tags: {type: "device", "device-type": "instrument"},
            class: {
                name: "TestPluginInstrumentBox", fields: {
                    1: {type: "pointer", name: "host", pointerType: Pointers.InstrumentHost, mandatory: true},
                    2: {type: "string", name: "label"}, 3: {type: "string", name: "icon"},
                    4: {type: "boolean", name: "enabled", value: true}, 5: {type: "boolean", name: "minimized", value: false}
                }
            }
        })
        const graph = graphOf()
        graph.beginTransaction()
        const instrument = PluginDevices.createInstrument(graph, "TestPluginInstrumentBox", UUID.generate(), box => box.icon.setValue("Piano"))
        graph.endTransaction()
        expect(instrument).toBeInstanceOf(InstrumentDeviceSchemaBox)
        expect(instrument.icon.getValue()).toBe("Piano")
        expect(() => PluginDevices.createEffect(graphOf(), "TestPluginInstrumentBox", UUID.generate())).toThrow(/'TestPluginInstrumentBox' is no effect/)
        expect(() => PluginDevices.createInstrument(graphOf(), "FoldDeviceBox", UUID.generate())).toThrow(/'FoldDeviceBox' is no instrument/)
    })
})
