import {describe, expect, it, vi} from "vitest"
import {RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {BoxGraph, Float32Field, SchemaBox, SchemaRegistry} from "@opendaw/lib-box"
import {BoxIO} from "@opendaw/studio-boxes"
import {readFileSync} from "node:fs"
import * as path from "node:path"
import {PluginManifests} from "./PluginManifests"
import {PluginDevices} from "./PluginDevices"
import {PluginMigrations} from "./PluginMigrations"
import {PluginSandboxMigrations} from "./PluginSandboxMigrations"

// a plugin from a file with a migrate.js that halves its gain once, run in process instead of a frame
const schema = JSON.parse(readFileSync(path.resolve(__dirname,
    "../../../plugin-kit/template/schema.json"), "utf8").replaceAll("__ID__", "acme.half").replaceAll("__KEY__", "Half"))[0]
const manifest = PluginManifests.parse({
    id: "acme.half", key: "Half", version: "1.0.0", kind: "audio-effect", name: "Half", icon: "Waveform", brief: "Half",
    description: "Halves", manual: "", tags: [], boxType: "acme.half:HalfDeviceBox", module: "acme_half.wasm", schema
})
const BOX = "acme.half:HalfDeviceBox"
SchemaRegistry.register(manifest.schema ?? schema)

const halve: PluginSandboxMigrations.Migrate = (context, box) => {
    const gain = context.field(box, "gain")
    const value = gain.getValue()
    if (typeof value === "number" && value > 1) {gain.setValue(value / 2)}
}

const graphWith = (gain: number): [BoxGraph<BoxIO.TypeMap>, SchemaBox] => {
    const graph = new BoxGraph<BoxIO.TypeMap>()
    graph.beginTransaction()
    const box = PluginDevices.createEffect(graph, BOX, UUID.generate(), created => {
        const field = created.field("gain").unwrap("gain")
        if (field instanceof Float32Field) {field.setValue(gain)}
    })
    graph.endTransaction()
    return [graph, box]
}

const gainOf = (box: SchemaBox): unknown => {
    const field = box.field("gain").unwrap("gain")
    return field instanceof Float32Field ? field.getValue() : undefined
}

describe("PluginSandboxMigrations", () => {
    it("runs from its own source text, as the frame runs it", () => {
        const [, box] = graphWith(8)
        const runIn: typeof PluginSandboxMigrations.runIn = new Function(`return ${PluginSandboxMigrations.runIn.toString()}`)()
        expect(runIn(halve, PluginSandboxMigrations.of(box)).values).toEqual({gain: 4})
    })
    it("refuses a field of another box or a field that does not exist", () => {
        const [, box] = graphWith(8)
        const snapshot = PluginSandboxMigrations.of(box)
        expect(() => PluginSandboxMigrations.runIn(context => context.field({name: BOX, uuid: "x"}, "gain"), snapshot)).toThrow(/own box/)
        expect(() => PluginSandboxMigrations.runIn((context, target) => context.field(target, "missing"), snapshot)).toThrow(/no field/)
    })
    it("writes a prepared answer, the migrated state counts as answered", async () => {
        const runner = vi.fn<PluginSandboxMigrations.Runner>(async snapshots =>
            snapshots.map(snapshot => PluginSandboxMigrations.runIn(halve, snapshot)))
        PluginMigrations.installSandboxed([BOX], runner)
        const [graph, box] = graphWith(8)
        await PluginMigrations.prepare(graph)
        PluginMigrations.migrate(graph)
        expect(gainOf(box)).toBe(4)
        await PluginMigrations.prepare(graph)
        PluginMigrations.migrate(graph)
        expect(gainOf(box)).toBe(4)
        expect(runner).toHaveBeenCalledTimes(1)
        PluginMigrations.uninstall([BOX])
    })
    it("reports a box whose migration was not prepared or answered with a wrong type, and leaves it", async () => {
        const notify = vi.spyOn(RuntimeNotifier, "notify").mockImplementation(() => {})
        const error = vi.spyOn(console, "error").mockImplementation(() => {})
        PluginMigrations.installSandboxed([BOX], async snapshots => snapshots.map(() => ({values: {gain: "loud"}, automation: {}, modulations: {}})))
        const [unprepared, first] = graphWith(6)
        PluginMigrations.migrate(unprepared)
        expect(gainOf(first)).toBe(6)
        const [graph, second] = graphWith(10)
        await PluginMigrations.prepare(graph)
        PluginMigrations.migrate(graph)
        expect(gainOf(second)).toBe(10)
        expect(notify).toHaveBeenCalledTimes(2)
        PluginMigrations.uninstall([BOX])
        notify.mockRestore()
        error.mockRestore()
    })
    it("asks again after a failed answer, a removed plugin forgets its answers and closes its sandbox once", async () => {
        const notify = vi.spyOn(RuntimeNotifier, "notify").mockImplementation(() => {})
        const error = vi.spyOn(console, "error").mockImplementation(() => {})
        const answers = [() => Promise.reject(new Error("too slow")),
            async (snapshots: ReadonlyArray<PluginSandboxMigrations.Snapshot>) => snapshots.map(snapshot => PluginSandboxMigrations.runIn(halve, snapshot))]
        const runner = vi.fn<PluginSandboxMigrations.Runner>(snapshots => (answers.shift() ?? answers[0])(snapshots))
        const release = vi.fn()
        PluginMigrations.installSandboxed([BOX], runner, release)
        const [graph, box] = graphWith(8)
        await PluginMigrations.prepare(graph)
        PluginMigrations.migrate(graph)
        expect(gainOf(box)).toBe(8)
        await PluginMigrations.prepare(graph)
        PluginMigrations.migrate(graph)
        expect(gainOf(box)).toBe(4)
        expect(runner).toHaveBeenCalledTimes(2)
        expect(release).not.toHaveBeenCalled()
        PluginMigrations.uninstall([BOX])
        expect(release).toHaveBeenCalledTimes(1)
        PluginMigrations.uninstall([BOX])
        expect(release).toHaveBeenCalledTimes(1)
        notify.mockRestore()
        error.mockRestore()
    })
    it("keys the same state alike and another state apart", () => {
        const [, box] = graphWith(8)
        const key = PluginSandboxMigrations.keyOf(PluginSandboxMigrations.of(box))
        expect(PluginSandboxMigrations.keyOf(PluginSandboxMigrations.of(box))).toBe(key)
        const field = box.field("gain").unwrap("gain")
        if (field instanceof Float32Field) {box.graph.beginTransaction(); field.setValue(9); box.graph.endTransaction()}
        expect(PluginSandboxMigrations.keyOf(PluginSandboxMigrations.of(box))).not.toBe(key)
    })
})
