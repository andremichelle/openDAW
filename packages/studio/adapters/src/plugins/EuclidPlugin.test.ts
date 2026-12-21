// Euclid became a plugin (plans/done/opendaw-plugin-euclid.md, step 4): its device and lane boxes are built from the
// catalogue's copies of crates/stock-devices/device-euclid/schema.json. The fixtures were written by the generated
// classes before they were deleted: the boxes and whole projects read and write the same bytes and checksums as before,
// the automation of the pattern and the grooves of the patterns still point into the device, a project with the old
// lane-wide mute and solo (written as that build stored it) is upgraded by the plugin's migrate.js, and the parameters map and show as the old adapter's.
import {beforeAll, describe, expect, it} from "vitest"
import {readFileSync} from "node:fs"
import * as path from "node:path"
import {pathToFileURL} from "node:url"
import {asInstanceOf, ByteArrayInput, int, Option, panic, StringMapping, UUID, ValueMapping} from "@opendaw/lib-std"
import {
    ArrayField,
    BooleanField,
    BoxGraph,
    DeviceFields,
    EffectDeviceSchemaBox,
    GraphBytes,
    Int32Field,
    PointerField,
    SchemaBox,
    SchemaObjectField,
    SchemaRegistry
} from "@opendaw/lib-box"
import {BoxIO, TrackBox} from "@opendaw/studio-boxes"
import {PluginCatalogue} from "./PluginCatalogue"
import {PluginDevices} from "./PluginDevices"
import {PluginMigrations} from "./PluginMigrations"
import {ProjectSkeleton} from "../project/ProjectSkeleton"
import {SchemaParameters} from "../devices/plugins/SchemaParameters"

const fixture = (name: string): Buffer => readFileSync(new URL(`./fixtures/${name}`, import.meta.url))
const hex = (bytes: Uint8Array): string => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("")
const fromHex = (text: string): Uint8Array => new Uint8Array(text.match(/../g)?.map(pair => parseInt(pair, 16)) ?? [])

type BoxFixture = { uuid: string, bytes: string, checksum: string }
type Fixtures = { device: { defaults: BoxFixture, edited: BoxFixture }, lane: { defaults: BoxFixture, edited: BoxFixture } }
const boxes: Fixtures = JSON.parse(fixture("EuclidBoxes.json").toString("utf8"))
const DEVICE = "2e7c1b4a-5d6f-4a8b-9c0d-1e2f3a4b5c6d"
const LANES = ["3f8d2c5b-6e7a-4b9c-8d1e-2f3a4b5c6d7e", "4a9e3d6c-7f8b-4c0d-9e2f-3a4b5c6d7e8f", "5b0f4e7d-8a9c-4d1e-8f3a-4b5c6d7e8f9a"]

const graphOf = (): BoxGraph<BoxIO.TypeMap> => new BoxGraph<BoxIO.TypeMap>(Option.None)

const built = (graph: BoxGraph, name: string, uuid: string): SchemaBox => {
    graph.beginTransaction()
    const box = asInstanceOf(name === "EuclidDeviceBox"
        ? PluginDevices.createEffect(graph, name, UUID.parse(uuid))
        : SchemaRegistry.create(graph, name, UUID.parse(uuid)).unwrap(name), SchemaBox)
    graph.endTransaction()
    return box
}

const int32 = (box: SchemaBox, name: string): int => DeviceFields.typed(box, name, Int32Field).getValue()
const flag = (box: SchemaBox, name: string): boolean => DeviceFields.typed(box, name, BooleanField).getValue()

// the project's boxes read back as the generated classes wrote them, field by field
const sameFields = (bytes: Buffer, boxGraph: BoxGraph): void => {
    const saved = GraphBytes.entries(ProjectSkeleton.graphChunk(new Uint8Array(bytes).buffer))
    expect(saved.length).toBe(boxGraph.boxes().length)
    saved.forEach(({name, uuid, fieldBytes}) => {
        const box = boxGraph.findBox(uuid).unwrap(name)
        expect(box.name).toBe(name)
        expect(Array.from(new Int8Array(box.toArrayBuffer())), name).toEqual(Array.from(fieldBytes))
    })
}

beforeAll(async () => {
    const module: unknown = await import(pathToFileURL(
        path.resolve(__dirname, "../../../stock-plugins/dist/plugins/opendaw.euclid/migrate.js")).href)
    if (PluginMigrations.isModule(module)) {PluginMigrations.install(["EuclidDeviceBox", "EuclidLaneBox"], module)}
})

describe("Euclid as a plugin", () => {
    it("knows both box types from the catalogue, version 1.0.0", () => {
        const manifest = PluginCatalogue.byKey("Euclid").unwrap("euclid")
        expect(manifest.version).toBe("1.0.0")
        expect(manifest.boxes?.map(({class: {name}}) => name)).toEqual(["EuclidLaneBox"])
        expect([manifest.script, manifest.migrate]).toEqual(["script.js", "migrate.js"])
        expect(BoxIO.names).not.toContain("EuclidDeviceBox")
        expect(BoxIO.names).not.toContain("EuclidLaneBox")
        expect(SchemaRegistry.find("EuclidLaneBox").nonEmpty()).toBe(true)
    })

    it.each(["device", "lane"] as const)("writes the default %s box as the generated class did", kind => {
        const graph = graphOf()
        const box = built(graph, kind === "device" ? "EuclidDeviceBox" : "EuclidLaneBox", boxes[kind].defaults.uuid)
        expect(hex(new Uint8Array(box.toArrayBuffer()))).toBe(boxes[kind].defaults.bytes)
        expect(hex(new Uint8Array(graph.checksum()))).toBe(boxes[kind].defaults.checksum)
    })

    it.each(["device", "lane"] as const)("reads an edited %s box of the generated class and writes it back unchanged", kind => {
        const graph = graphOf()
        const box = built(graph, kind === "device" ? "EuclidDeviceBox" : "EuclidLaneBox", boxes[kind].edited.uuid)
        graph.beginTransaction()
        box.read(new ByteArrayInput(fromHex(boxes[kind].edited.bytes).buffer))
        graph.endTransaction()
        if (kind === "device") {
            expect([int32(box, "pattern"), int32(box, "length"), int32(box, "rate"), int32(box, "seed")]).toEqual([3, 64, 1, 12345])
        } else {
            expect([int32(box, "index"), int32(box, "note"), int32(box, "gate")]).toEqual([4, 38, 1])
            expect([int32(box, "stepsB"), int32(box, "pulsesB"), int32(box, "repeatsB")]).toEqual([12, 5, 4])
            expect([flag(box, "muteC"), flag(box, "soloD"), flag(box, "muteA")]).toEqual([true, true, false])
        }
        expect(hex(new Uint8Array(box.toArrayBuffer()))).toBe(boxes[kind].edited.bytes)
        expect(hex(new Uint8Array(graph.checksum()))).toBe(boxes[kind].edited.checksum)
    })

    it("opens a project saved with the generated classes: its lanes, grooves and the automation of the pattern", () => {
        const bytes = fixture("EuclidProject.od")
        const {boxGraph, mandatoryBoxes: {rootBox}} = ProjectSkeleton.decode(new Uint8Array(bytes).buffer)
        expect(hex(new Uint8Array(boxGraph.checksum()))).toBe(fixture("EuclidProject.checksum").toString("utf8").trim())
        const device = asInstanceOf(boxGraph.findBox(UUID.parse(DEVICE)).unwrap("device"), EffectDeviceSchemaBox)
        const lanes = device.field("lanes").unwrap("lanes").pointerHub.incoming().map(({box}) => asInstanceOf(box, SchemaBox))
            .sort((a, b) => int32(a, "index") - int32(b, "index"))
        expect(lanes.map(lane => UUID.toString(lane.address.uuid))).toEqual(LANES)
        expect(lanes.map(lane => int32(lane, "note"))).toEqual([36, 38, 42])
        expect(lanes.map(lane => int32(lane, "stepsB"))).toEqual([8, 12, 16])
        expect(lanes.map(lane => flag(lane, "muteB"))).toEqual([false, true, false])
        const groove = rootBox.groove.targetVertex.unwrap("groove").box
        const grooves = DeviceFields.typed(device, "patterns", ArrayField).fields()
            .map(pattern => DeviceFields.typed(asInstanceOf(pattern, SchemaObjectField), "groove", PointerField).targetVertex
                .mapOr(vertex => vertex.box === groove, false))
        expect(grooves).toEqual([true, false, true, false, false, false, false, false])
        const track = boxGraph.findBox(UUID.parse("6c1a5f8e-9b0d-4e2f-9a4b-5c6d7e8f9a0b")).unwrap("track")
        expect(asInstanceOf(track, TrackBox).target.targetVertex.unwrap("target")).toBe(DeviceFields.typed(device, "pattern", Int32Field))
        sameFields(bytes, boxGraph)
    })

    it("upgrades a project with the lane-wide mute and solo by its migration, once", () => {
        const bytes = fixture("EuclidProjectLaneFlags.od")
        // the build of 2026-11-14 to 11-17 stored fields 7 and 8, this build reads them and never writes them back
        const {boxGraph} = ProjectSkeleton.decode(new Uint8Array(bytes).buffer)
        const lanes = LANES.map(uuid => asInstanceOf(boxGraph.findBox(UUID.parse(uuid)).unwrap(uuid), SchemaBox))
        expect(lanes.map(lane => [flag(lane, "mute"), flag(lane, "solo")])).toEqual([[false, false], [true, false], [false, true]])
        PluginMigrations.migrate(boxGraph)
        const patterns = "ABCDEFGH".split("")
        expect(lanes.map(lane => [flag(lane, "mute"), flag(lane, "solo")])).toEqual([[false, false], [false, false], [false, false]])
        expect(patterns.map(pattern => flag(lanes[1], `mute${pattern}`))).toEqual(patterns.map(() => true))
        expect(patterns.map(pattern => flag(lanes[2], `solo${pattern}`))).toEqual(patterns.map(() => true))
        expect(patterns.map(pattern => flag(lanes[0], `mute${pattern}`) || flag(lanes[0], `solo${pattern}`))).toEqual(patterns.map(() => false))
        const checksum = Array.from(boxGraph.checksum())
        PluginMigrations.migrate(boxGraph)
        expect(Array.from(boxGraph.checksum())).toEqual(checksum)
    })

    it("maps and shows pattern, length and rate as the old adapter did", () => {
        const device = asInstanceOf(built(graphOf(), "EuclidDeviceBox", DEVICE), EffectDeviceSchemaBox)
        const byName = Object.fromEntries(SchemaParameters.describe(device).map(description =>
            description.type === "number" ? [description.name, description] : panic(`${description.name} is no number`)))
        expect(Object.keys(byName)).toEqual(["Pattern", "Length", "Rate"])
        const {Pattern: pattern, Length: length, Rate: rate} = byName
        const mappings = {Pattern: ValueMapping.linearInteger(-1, 7), Length: ValueMapping.linearInteger(0, 128), Rate: ValueMapping.linearInteger(0, 4)}
        Object.entries(mappings).forEach(([name, mapping]) => [0.0, 0.1, 0.5, 0.9, 1.0].forEach(unit =>
            expect(byName[name].valueMapping.y(unit), name).toBe(mapping.y(unit))))
        expect([-1, 0, 7].map(value => pattern.stringMapping.x(value))).toEqual([
            {unit: "", value: "Off"}, {unit: "", value: "1"}, {unit: "", value: "8"}])
        expect(["off", " OFF ", "3", "0", "99", "x"].map(text => pattern.stringMapping.y(text))).toEqual([
            {type: "explicit", value: -1}, {type: "explicit", value: -1}, {type: "explicit", value: 2},
            {type: "explicit", value: 0}, {type: "explicit", value: 7}, {type: "unknown", value: "x"}])
        expect([0, 16].map(value => length.stringMapping.x(value))).toEqual([{unit: "", value: "Off"}, {unit: "", value: "16"}])
        expect(["off", "0", "200", "-5", "x"].map(text => length.stringMapping.y(text))).toEqual([
            {type: "explicit", value: 0}, {type: "explicit", value: 0}, {type: "explicit", value: 128},
            {type: "explicit", value: 0}, {type: "unknown", value: "x"}])
        const rates = StringMapping.indices("", ["÷4", "÷2", "×1", "×2", "×4"])
        expect([0, 2, 4].map(value => rate.stringMapping.x(value))).toEqual([0, 2, 4].map(value => rates.x(value)))
        expect(rate.stringMapping.y("×2")).toEqual(rates.y("×2"))
    })
})
