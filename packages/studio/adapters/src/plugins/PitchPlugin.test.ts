// Pitch became a plugin (packages/studio/stock-plugins/docs/moving-a-stock-device.md): its box is built from the
// catalogue's copy of crates/stock-devices/device-pitch/schema.json. The fixtures were written by the generated class
// before it was deleted: the box and a whole project must read and write the same bytes and checksums as before, the
// automation of its semitones must still point into it, and its parameters must map and show as its old adapter's.
import {describe, expect, it} from "vitest"
import {readFileSync} from "node:fs"
import {ByteArrayInput, Option, panic, StringMapping, UUID, ValueMapping} from "@opendaw/lib-std"
import {BoxGraph, DeviceFields, DeviceSchemaBox, EffectDeviceSchemaBox, Float32Field, GraphBytes, Int32Field, SchemaRegistry} from "@opendaw/lib-box"
import {BoxIO, TrackBox} from "@opendaw/studio-boxes"
import {PluginCatalogue} from "./PluginCatalogue"
import {PluginDevices} from "./PluginDevices"
import {ProjectSkeleton} from "../project/ProjectSkeleton"
import {SchemaParameters} from "../devices/plugins/SchemaParameters"
import {PluginMidiEffectAdapter} from "../devices/plugins/PluginMidiEffectAdapter"
import {BoxAdaptersContext} from "../BoxAdaptersContext"
import {BoxAdapters} from "../BoxAdapters"
import {ParameterFieldAdapters} from "../ParameterFieldAdapters"

const fixture = (name: string): Buffer => readFileSync(new URL(`./fixtures/${name}`, import.meta.url))
const hex = (bytes: Uint8Array): string => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("")
const fromHex = (text: string): Uint8Array => new Uint8Array(text.match(/../g)?.map(pair => parseInt(pair, 16)) ?? [])

type BoxFixture = { uuid: string, bytes: string, checksum: string }
const boxes: { edited: BoxFixture, defaults: BoxFixture } = JSON.parse(fixture("PitchDeviceBox.json").toString("utf8"))

const graphOf = (): BoxGraph<BoxIO.TypeMap> => new BoxGraph<BoxIO.TypeMap>(Option.None)

const createPitch = (graph: BoxGraph, uuid: string): EffectDeviceSchemaBox => {
    graph.beginTransaction()
    const box = PluginDevices.createEffect(graph, "PitchDeviceBox", UUID.parse(uuid))
    graph.endTransaction()
    return box
}

describe("Pitch as a plugin", () => {
    it("knows the schema from the catalogue, version 1.0.0, and builds a device box from it", () => {
        expect(SchemaRegistry.find("PitchDeviceBox").nonEmpty()).toBe(true)
        expect(BoxIO.names).not.toContain("PitchDeviceBox")
        expect(PluginCatalogue.byKey("Pitch").unwrap("pitch").version).toBe("1.0.0")
        const box = createPitch(graphOf(), boxes.defaults.uuid)
        expect(box).toBeInstanceOf(DeviceSchemaBox)
        expect(box.tags.deviceType).toBe("midi-effect")
    })

    it("writes the default box as the generated class did", () => {
        const graph = graphOf()
        const box = createPitch(graph, boxes.defaults.uuid)
        expect(DeviceFields.typed(box, "octaves", Int32Field).getValue()).toBe(0)
        expect(DeviceFields.typed(box, "cents", Float32Field).getValue()).toBe(0.0)
        expect(hex(new Uint8Array(box.toArrayBuffer()))).toBe(boxes.defaults.bytes)
        expect(hex(new Uint8Array(graph.checksum()))).toBe(boxes.defaults.checksum)
    })

    it("reads an edited box of the generated class and writes it back unchanged", () => {
        const graph = graphOf()
        const box = createPitch(graph, boxes.edited.uuid)
        graph.beginTransaction()
        box.read(new ByteArrayInput(fromHex(boxes.edited.bytes).buffer))
        graph.endTransaction()
        expect(box.label.getValue()).toBe("Pitch Fixture")
        expect(box.index.getValue()).toBe(1)
        expect(box.enabled.getValue()).toBe(false)
        expect(box.minimized.getValue()).toBe(true)
        expect(DeviceFields.typed(box, "octaves", Int32Field).getValue()).toBe(-2)
        expect(DeviceFields.typed(box, "semiTones", Int32Field).getValue()).toBe(7)
        expect(DeviceFields.typed(box, "cents", Float32Field).getValue()).toBe(-12.5)
        expect(hex(new Uint8Array(box.toArrayBuffer()))).toBe(boxes.edited.bytes)
        expect(hex(new Uint8Array(graph.checksum()))).toBe(boxes.edited.checksum)
    })

    it("opens a project saved with the generated class, its automation still targets the semitones", () => {
        const bytes = fixture("PitchProject.od")
        const {boxGraph} = ProjectSkeleton.decode(new Uint8Array(bytes).buffer)
        expect(hex(new Uint8Array(boxGraph.checksum()))).toBe(fixture("PitchProject.checksum").toString("utf8").trim())
        const pitch = boxGraph.findBox(UUID.parse("6b8d0f2a-4e5c-4f9b-9d3e-5f7a9b1c3d4e")).unwrap("pitch")
        expect(pitch).toBeInstanceOf(DeviceSchemaBox)
        if (!(pitch instanceof DeviceSchemaBox)) {return}
        expect(DeviceFields.typed(pitch, "octaves", Int32Field).getValue()).toBe(1)
        expect(DeviceFields.typed(pitch, "semiTones", Int32Field).getValue()).toBe(-5)
        expect(DeviceFields.typed(pitch, "cents", Float32Field).getValue()).toBe(25.0)
        expect(pitch.host.targetVertex.nonEmpty()).toBe(true)
        const track = boxGraph.findBox(UUID.parse("7c9e1a3b-5f6d-4a0c-8e4f-6a8b0c2d4e5f")).unwrap("track")
        expect(track).toBeInstanceOf(TrackBox)
        if (!(track instanceof TrackBox)) {return}
        expect(track.target.targetVertex.unwrap("target")).toBe(DeviceFields.typed(pitch, "semiTones", Int32Field))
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
        const box = createPitch(graphOf(), boxes.defaults.uuid)
        const descriptions = SchemaParameters.describe(box)
        expect(descriptions.map(({name}) => name)).toEqual(["Semi-Tones", "Cents", "Octaves"])
        const expected: Record<string, { value: ValueMapping<number>, string: StringMapping<number>, anchor?: number }> = {
            "Semi-Tones": {value: ValueMapping.linearInteger(-36, 36), string: StringMapping.numeric({unit: "st", fractionDigits: 0})},
            Cents: {value: ValueMapping.linear(-50.0, 50.0), string: StringMapping.numeric({unit: "cents", fractionDigits: 1})},
            Octaves: {value: ValueMapping.linearInteger(-7, 7), string: StringMapping.numeric({unit: "oct", fractionDigits: 0})}
        }
        descriptions.forEach(description => {
            if (description.type !== "number") {return panic(`${description.name} is no number`)}
            const mapping = expected[description.name]
            expect(description.anchor).toBe(mapping.anchor)
            for (const unit of [0.0, 0.1, 0.25, 0.5, 0.75, 0.9, 1.0]) {
                const value = description.valueMapping.y(unit)
                expect(value).toBe(mapping.value.y(unit))
                expect(description.valueMapping.x(value)).toBe(mapping.value.x(value))
                expect(description.stringMapping.x(value)).toEqual(mapping.string.x(value))
                const {value: text, unit: shown} = mapping.string.x(value)
                expect(description.stringMapping.y(`${text}${shown}`)).toEqual(mapping.string.y(`${text}${shown}`))
            }
        })
    })

    it("has the old adapter's manual, common fields and parameters by name", () => {
        const graph = graphOf()
        const box = createPitch(graph, boxes.defaults.uuid)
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
        const adapter = new PluginMidiEffectAdapter(context, box)
        expect(adapter.manualUrl).toBe("manuals/devices/midi/pitch")
        expect(adapter.labelField).toBe(box.label)
        expect(adapter.indexField).toBe(box.index)
        expect(SchemaParameters.knob(adapter.parameters, "cents").field).toBe(DeviceFields.typed(box, "cents", Float32Field))
        expect(SchemaParameters.knob(adapter.parameters, "semiTones").name).toBe("Semi-Tones")
        expect(() => SchemaParameters.knob(adapter.parameters, "label")).toThrow(/label/)
        adapter.terminate()
        adapters.terminate()
    })
})
