// Waveshaper became a plugin (packages/studio/stock-plugins/docs/moving-a-stock-device.md): its box is built from the
// catalogue's copy of crates/stock-devices/device-waveshaper/schema.json. The fixtures were written by the generated
// class before it was deleted: the box and a whole project must read and write the same bytes and checksums as before,
// the automation of its input gain must still point into it, and its parameters must map and show as its old adapter's.
import {describe, expect, it} from "vitest"
import {readFileSync} from "node:fs"
import {ByteArrayInput, Option, panic, StringMapping, UUID, ValueMapping} from "@opendaw/lib-std"
import {BoxGraph, DeviceFields, DeviceSchemaBox, EffectDeviceSchemaBox, Float32Field, GraphBytes, SchemaRegistry, StringField} from "@opendaw/lib-box"
import {BoxIO, TrackBox} from "@opendaw/studio-boxes"
import {PluginCatalogue} from "./PluginCatalogue"
import {PluginDevices} from "./PluginDevices"
import {ProjectSkeleton} from "../project/ProjectSkeleton"
import {SchemaParameters} from "../devices/plugins/SchemaParameters"
import {PluginAudioEffectAdapter} from "../devices/plugins/PluginAudioEffectAdapter"
import {BoxAdaptersContext} from "../BoxAdaptersContext"
import {BoxAdapters} from "../BoxAdapters"
import {ParameterFieldAdapters} from "../ParameterFieldAdapters"

const fixture = (name: string): Buffer => readFileSync(new URL(`./fixtures/${name}`, import.meta.url))
const hex = (bytes: Uint8Array): string => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("")
const fromHex = (text: string): Uint8Array => new Uint8Array(text.match(/../g)?.map(pair => parseInt(pair, 16)) ?? [])

type BoxFixture = { uuid: string, bytes: string, checksum: string }
const boxes: { edited: BoxFixture, defaults: BoxFixture } = JSON.parse(fixture("WaveshaperDeviceBox.json").toString("utf8"))

const graphOf = (): BoxGraph<BoxIO.TypeMap> => new BoxGraph<BoxIO.TypeMap>(Option.None)

const createWaveshaper = (graph: BoxGraph, uuid: string): EffectDeviceSchemaBox => {
    graph.beginTransaction()
    const box = PluginDevices.createEffect(graph, "WaveshaperDeviceBox", UUID.parse(uuid))
    graph.endTransaction()
    return box
}

describe("Waveshaper as a plugin", () => {
    it("knows the schema from the catalogue, version 1.0.0, and builds a device box from it", () => {
        expect(SchemaRegistry.find("WaveshaperDeviceBox").nonEmpty()).toBe(true)
        expect(BoxIO.names).not.toContain("WaveshaperDeviceBox")
        expect(PluginCatalogue.byKey("Waveshaper").unwrap("waveshaper").version).toBe("1.0.0")
        const box = createWaveshaper(graphOf(), boxes.defaults.uuid)
        expect(box).toBeInstanceOf(DeviceSchemaBox)
        expect(box.tags.deviceType).toBe("audio-effect")
    })

    it("writes the default box as the generated class did", () => {
        const graph = graphOf()
        const box = createWaveshaper(graph, boxes.defaults.uuid)
        expect(DeviceFields.typed(box, "equation", StringField).getValue()).toBe("hardclip")
        expect(hex(new Uint8Array(box.toArrayBuffer()))).toBe(boxes.defaults.bytes)
        expect(hex(new Uint8Array(graph.checksum()))).toBe(boxes.defaults.checksum)
    })

    it("reads an edited box of the generated class and writes it back unchanged", () => {
        const graph = graphOf()
        const box = createWaveshaper(graph, boxes.edited.uuid)
        graph.beginTransaction()
        box.read(new ByteArrayInput(fromHex(boxes.edited.bytes).buffer))
        graph.endTransaction()
        expect(box.label.getValue()).toBe("Waveshaper Fixture")
        expect(box.index.getValue()).toBe(3)
        expect(box.enabled.getValue()).toBe(false)
        expect(box.minimized.getValue()).toBe(true)
        expect(DeviceFields.typed(box, "equation", StringField).getValue()).toBe("asymmetric")
        expect(DeviceFields.typed(box, "inputGain", Float32Field).getValue()).toBe(17.25)
        expect(DeviceFields.typed(box, "outputGain", Float32Field).getValue()).toBe(-6.5)
        expect(DeviceFields.typed(box, "mix", Float32Field).getValue()).toBe(0.25)
        expect(hex(new Uint8Array(box.toArrayBuffer()))).toBe(boxes.edited.bytes)
        expect(hex(new Uint8Array(graph.checksum()))).toBe(boxes.edited.checksum)
    })

    it("opens a project saved with the generated class, its automation still targets the input gain", () => {
        const bytes = fixture("WaveshaperProject.od")
        const {boxGraph} = ProjectSkeleton.decode(new Uint8Array(bytes).buffer)
        expect(hex(new Uint8Array(boxGraph.checksum()))).toBe(fixture("WaveshaperProject.checksum").toString("utf8").trim())
        const waveshaper = boxGraph.findBox(UUID.parse("4c2b7e1a-9d3f-4a6b-8e5c-1f2a3b4c5d6e")).unwrap("waveshaper")
        expect(waveshaper).toBeInstanceOf(DeviceSchemaBox)
        if (!(waveshaper instanceof DeviceSchemaBox)) {return}
        expect(DeviceFields.typed(waveshaper, "equation", StringField).getValue()).toBe("tanh")
        expect(DeviceFields.typed(waveshaper, "inputGain", Float32Field).getValue()).toBe(12.5)
        expect(DeviceFields.typed(waveshaper, "outputGain", Float32Field).getValue()).toBe(-3.0)
        expect(DeviceFields.typed(waveshaper, "mix", Float32Field).getValue()).toBe(0.75)
        expect(waveshaper.host.targetVertex.nonEmpty()).toBe(true)
        const track = boxGraph.findBox(UUID.parse("5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a")).unwrap("track")
        expect(track).toBeInstanceOf(TrackBox)
        if (!(track instanceof TrackBox)) {return}
        expect(track.target.targetVertex.unwrap("target")).toBe(DeviceFields.typed(waveshaper, "inputGain", Float32Field))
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
        const box = createWaveshaper(graphOf(), boxes.defaults.uuid)
        const descriptions = SchemaParameters.describe(box)
        expect(descriptions.map(({name}) => name)).toEqual(["Input", "Output", "Mix"])
        const expected: Record<string, { value: ValueMapping<number>, string: StringMapping<number> }> = {
            Input: {value: ValueMapping.linear(0.0, 40.0), string: StringMapping.decible},
            Output: {value: ValueMapping.linear(-24.0, 24.0), string: StringMapping.decible},
            Mix: {value: ValueMapping.unipolar(), string: StringMapping.percent()}
        }
        descriptions.forEach(description => {
            if (description.type !== "number") {return panic(`${description.name} is no number`)}
            const mapping = expected[description.name]
            expect(description.anchor).toBeUndefined()
            for (const unit of [0.0, 0.1, 0.25, 0.5, 0.75, 0.9, 1.0]) {
                const value = description.valueMapping.y(unit)
                expect(value).toBe(mapping.value.y(unit))
                expect(description.valueMapping.x(value)).toBe(mapping.value.x(value))
                expect(description.stringMapping.x(value)).toEqual(mapping.string.x(value))
            }
        })
    })

    it("has the old adapter's manual, common fields and parameters by name", () => {
        const graph = graphOf()
        const box = createWaveshaper(graph, boxes.defaults.uuid)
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
        expect(adapter.manualUrl).toBe("manuals/devices/audio/waveshaper")
        expect(adapter.labelField).toBe(box.label)
        expect(adapter.indexField).toBe(box.index)
        expect(SchemaParameters.knob(adapter.parameters, "inputGain").field).toBe(DeviceFields.typed(box, "inputGain", Float32Field))
        expect(SchemaParameters.knob(adapter.parameters, "mix").name).toBe("Mix")
        expect(() => SchemaParameters.knob(adapter.parameters, "equation")).toThrow(/equation/)
        adapter.terminate()
        adapters.terminate()
    })
})
