// Velocity became a plugin (packages/studio/stock-plugins/docs/moving-a-stock-device.md): its box is built from the
// catalogue's copy of crates/stock-devices/device-velocity/schema.json. The fixtures were written by the generated
// class before it was deleted: the box and a whole project must read and write the same bytes and checksums as before,
// the automation of its magnet position must still point into it, and its parameters must map and show as its old
// adapter's, the seed with its knob range of 0 to 65535 although the field takes any integer.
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
const boxes: { edited: BoxFixture, defaults: BoxFixture } = JSON.parse(fixture("VelocityDeviceBox.json").toString("utf8"))

const graphOf = (): BoxGraph<BoxIO.TypeMap> => new BoxGraph<BoxIO.TypeMap>(Option.None)

const createVelocity = (graph: BoxGraph, uuid: string): EffectDeviceSchemaBox => {
    graph.beginTransaction()
    const box = PluginDevices.createEffect(graph, "VelocityDeviceBox", UUID.parse(uuid))
    graph.endTransaction()
    return box
}

describe("Velocity as a plugin", () => {
    it("knows the schema from the catalogue, version 1.0.0, and builds a device box from it", () => {
        expect(SchemaRegistry.find("VelocityDeviceBox").nonEmpty()).toBe(true)
        expect(BoxIO.names).not.toContain("VelocityDeviceBox")
        expect(PluginCatalogue.byKey("Velocity").unwrap("velocity").version).toBe("1.0.0")
        const box = createVelocity(graphOf(), boxes.defaults.uuid)
        expect(box).toBeInstanceOf(DeviceSchemaBox)
        expect(box.tags.deviceType).toBe("midi-effect")
    })

    it("writes the default box as the generated class did", () => {
        const graph = graphOf()
        const box = createVelocity(graph, boxes.defaults.uuid)
        expect(DeviceFields.typed(box, "randomSeed", Int32Field).getValue()).toBe(0x800)
        expect(DeviceFields.typed(box, "mix", Float32Field).getValue()).toBe(1.0)
        expect(hex(new Uint8Array(box.toArrayBuffer()))).toBe(boxes.defaults.bytes)
        expect(hex(new Uint8Array(graph.checksum()))).toBe(boxes.defaults.checksum)
    })

    it("reads an edited box of the generated class and writes it back unchanged", () => {
        const graph = graphOf()
        const box = createVelocity(graph, boxes.edited.uuid)
        graph.beginTransaction()
        box.read(new ByteArrayInput(fromHex(boxes.edited.bytes).buffer))
        graph.endTransaction()
        expect(box.label.getValue()).toBe("Velocity Fixture")
        expect(box.index.getValue()).toBe(2)
        expect(box.enabled.getValue()).toBe(false)
        expect(box.minimized.getValue()).toBe(true)
        expect(DeviceFields.typed(box, "magnetPosition", Float32Field).getValue()).toBe(0.75)
        expect(DeviceFields.typed(box, "magnetStrength", Float32Field).getValue()).toBe(0.5)
        expect(DeviceFields.typed(box, "randomSeed", Int32Field).getValue()).toBe(4711)
        expect(DeviceFields.typed(box, "randomAmount", Float32Field).getValue()).toBe(0.25)
        expect(DeviceFields.typed(box, "offset", Float32Field).getValue()).toBe(-0.375)
        expect(DeviceFields.typed(box, "mix", Float32Field).getValue()).toBe(0.625)
        expect(hex(new Uint8Array(box.toArrayBuffer()))).toBe(boxes.edited.bytes)
        expect(hex(new Uint8Array(graph.checksum()))).toBe(boxes.edited.checksum)
    })

    it("opens a project saved with the generated class, its automation still targets the magnet position", () => {
        const bytes = fixture("VelocityProject.od")
        const {boxGraph} = ProjectSkeleton.decode(new Uint8Array(bytes).buffer)
        expect(hex(new Uint8Array(boxGraph.checksum()))).toBe(fixture("VelocityProject.checksum").toString("utf8").trim())
        const velocity = boxGraph.findBox(UUID.parse("ad4f6b8c-5e7a-4c9d-9f2b-3a4c5d6e7f80")).unwrap("velocity")
        expect(velocity).toBeInstanceOf(DeviceSchemaBox)
        if (!(velocity instanceof DeviceSchemaBox)) {return}
        expect(DeviceFields.typed(velocity, "magnetPosition", Float32Field).getValue()).toBe(0.25)
        expect(DeviceFields.typed(velocity, "magnetStrength", Float32Field).getValue()).toBeCloseTo(0.8, 6)
        expect(DeviceFields.typed(velocity, "randomSeed", Int32Field).getValue()).toBe(1234)
        expect(DeviceFields.typed(velocity, "offset", Float32Field).getValue()).toBe(0.125)
        expect(velocity.host.targetVertex.nonEmpty()).toBe(true)
        const track = boxGraph.findBox(UUID.parse("be5a7c9d-6f8b-4dae-8a3c-4b5d6e7f8091")).unwrap("track")
        expect(track).toBeInstanceOf(TrackBox)
        if (!(track instanceof TrackBox)) {return}
        expect(track.target.targetVertex.unwrap("target")).toBe(DeviceFields.typed(velocity, "magnetPosition", Float32Field))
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
        const box = createVelocity(graphOf(), boxes.defaults.uuid)
        const descriptions = SchemaParameters.describe(box)
        expect(descriptions.map(({name}) => name)).toEqual(["Position", "Strength", "Seed", "Amount", "Offset", "Mix"])
        const expected: Record<string, { value: ValueMapping<number>, string: StringMapping<number>, anchor?: number }> = {
            Position: {value: ValueMapping.unipolar(), string: StringMapping.percent()},
            Strength: {value: ValueMapping.unipolar(), string: StringMapping.percent()},
            Seed: {value: ValueMapping.linearInteger(0, 0xFFFF), string: StringMapping.numeric({unit: "", fractionDigits: 0})},
            Amount: {value: ValueMapping.unipolar(), string: StringMapping.percent()},
            Offset: {value: ValueMapping.bipolar(), string: StringMapping.percent(), anchor: 0.5},
            Mix: {value: ValueMapping.unipolar(), string: StringMapping.percent()}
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
        const box = createVelocity(graph, boxes.defaults.uuid)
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
        expect(adapter.manualUrl).toBe("manuals/devices/midi/velocity")
        expect(adapter.labelField).toBe(box.label)
        expect(adapter.indexField).toBe(box.index)
        expect(SchemaParameters.knob(adapter.parameters, "magnetPosition").field).toBe(DeviceFields.typed(box, "magnetPosition", Float32Field))
        expect(SchemaParameters.knob(adapter.parameters, "randomSeed").name).toBe("Seed")
        expect(() => SchemaParameters.knob(adapter.parameters, "label")).toThrow(/label/)
        adapter.terminate()
        adapters.terminate()
    })
})
