// Every stock device moved with scripts/move-stock-device.ts is checked here against what its generated class and its
// old adapter recorded before they were deleted (fixtures/stock): the plugin's box writes the same bytes and checksum,
// reads an edited box and writes it back unchanged, a saved project with the device opens with the same checksum and
// field bytes and its automation still targets the same field, and every parameter maps, shows and parses as before.
import {describe, expect, it} from "vitest"
import {readdirSync, readFileSync} from "node:fs"
import {ByteArrayInput, isDefined, Option, UUID} from "@opendaw/lib-std"
import {BoxGraph, DeviceSchemaBox, GraphBytes, SchemaBox} from "@opendaw/lib-box"
import {BoxIO, TrackBox} from "@opendaw/studio-boxes"
import {PluginDevices} from "./PluginDevices"
import {PluginCatalogue} from "./PluginCatalogue"
import {ProjectSkeleton} from "../project/ProjectSkeleton"
import {PluginAudioEffectAdapter} from "../devices/plugins/PluginAudioEffectAdapter"
import {PluginMidiEffectAdapter} from "../devices/plugins/PluginMidiEffectAdapter"
import {PluginInstrumentAdapter} from "../devices/plugins/PluginInstrumentAdapter"
import {StockDeviceRecords} from "../../scripts/StockDeviceRecords"

const FIXTURES = new URL("./fixtures/stock/", import.meta.url)
const hex = (bytes: Uint8Array): string => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("")
const fromHex = (text: string): Uint8Array => new Uint8Array(text.match(/../g)?.map(pair => parseInt(pair, 16)) ?? [])

type BoxFixture = { readonly uuid: string, readonly bytes: string, readonly checksum: string }
type Fixture = {
    readonly kind: "audio-effect" | "midi-effect" | "instrument"
    readonly device: string
    readonly automated: string
    readonly checksum: string
    readonly defaults: BoxFixture
    readonly edited: BoxFixture
    readonly parameters: ReadonlyArray<StockDeviceRecords.Record>
}

const recorded: ReadonlyArray<string> = readdirSync(FIXTURES).filter(file => file.endsWith(".json")).map(file => file.slice(0, -5))
const fixtureOf = (boxName: string): Fixture => JSON.parse(readFileSync(new URL(`${boxName}.json`, FIXTURES), "utf8"))

const create = (graph: BoxGraph, boxName: string, kind: Fixture["kind"], uuid: string): DeviceSchemaBox => {
    graph.beginTransaction()
    const box = kind === "instrument"
        ? PluginDevices.createInstrument(graph, boxName, UUID.parse(uuid))
        : PluginDevices.createEffect(graph, boxName, UUID.parse(uuid))
    graph.endTransaction()
    return box
}

describe("stock devices moved to plugins", () => {
    it("has recorded fixtures", () => expect(recorded.length).toBeGreaterThan(0))

    describe.each(recorded)("%s", boxName => {
        const fixture = fixtureOf(boxName)
        it("is a plugin with a schema, no generated class is left", () => {
            expect(BoxIO.names).not.toContain(boxName)
            const plugin = PluginCatalogue.byBoxType(boxName).unwrap(boxName)
            expect(plugin.version).toBe("1.0.0")
            expect(plugin.kind).toBe(fixture.kind)
        })
        it("writes the default box as the generated class did", () => {
            const graph = new BoxGraph(Option.None)
            const box = create(graph, boxName, fixture.kind, fixture.defaults.uuid)
            expect(hex(new Uint8Array(box.toArrayBuffer()))).toBe(fixture.defaults.bytes)
            expect(hex(new Uint8Array(graph.checksum()))).toBe(fixture.defaults.checksum)
        })
        it("reads an edited box of the generated class and writes it back unchanged", () => {
            const graph = new BoxGraph(Option.None)
            const box = create(graph, boxName, fixture.kind, fixture.edited.uuid)
            graph.beginTransaction()
            box.read(new ByteArrayInput(fromHex(fixture.edited.bytes).buffer))
            graph.endTransaction()
            expect(hex(new Uint8Array(box.toArrayBuffer()))).toBe(fixture.edited.bytes)
            expect(hex(new Uint8Array(graph.checksum()))).toBe(fixture.edited.checksum)
        })
        it("opens a project saved with the generated class, its automation still targets the same field", () => {
            const bytes = readFileSync(new URL(`${boxName}.od`, FIXTURES))
            const {boxGraph} = ProjectSkeleton.decode(new Uint8Array(bytes).buffer)
            expect(hex(new Uint8Array(boxGraph.checksum()))).toBe(fixture.checksum)
            const device = boxGraph.findBox(UUID.parse(fixture.device)).unwrap("device")
            expect(device).toBeInstanceOf(DeviceSchemaBox)
            if (fixture.automated !== "") {
                const track = boxGraph.boxes().find((box): box is TrackBox => box instanceof TrackBox && box.target.nonEmpty())
                const target = track?.target.targetVertex.unwrap("target")
                expect(target?.box).toBe(device)
                expect(target?.address.fieldKeys.join("/")).toBe(fixture.automated)
            }
            const saved = GraphBytes.entries(ProjectSkeleton.graphChunk(new Uint8Array(bytes).buffer))
            expect(saved.length).toBe(boxGraph.boxes().length)
            saved.forEach(({name, uuid, fieldBytes}) => {
                const box = boxGraph.findBox(uuid).unwrap(name)
                expect(Array.from(new Int8Array(box.toArrayBuffer())), name).toEqual(Array.from(fieldBytes))
            })
        })
        it("maps, shows and parses every parameter as the old adapter did", () => {
            const graph = new BoxGraph(Option.None)
            const box = create(graph, boxName, fixture.kind, fixture.defaults.uuid)
            const context = StockDeviceRecords.context(graph)
            const adapter = box instanceof SchemaBox && fixture.kind === "instrument"
                ? new PluginInstrumentAdapter(context, box)
                : fixture.kind === "midi-effect" ? new PluginMidiEffectAdapter(context, box) : new PluginAudioEffectAdapter(context, box)
            const live = new Map(context.parameterFieldAdapters.adapters()
                .map(parameter => [parameter.field.address.fieldKeys.join("/"), parameter]))
            expect(Array.from(live.keys()).toSorted()).toEqual(fixture.parameters.map(({keys}) => keys).toSorted())
            fixture.parameters.forEach(parameter => {
                const now = live.get(parameter.keys)
                expect(now, parameter.keys).toBeDefined()
                if (isDefined(now)) {expect(StockDeviceRecords.compare(parameter, now), parameter.name).toEqual([])}
            })
            adapter.terminate()
        })
    })
})
