// plans/plugin-versions.md section 5: what the Community learns about a new version of a plugin, rendered by the real engine
import {readFileSync} from "node:fs"
import {fileURLToPath} from "node:url"
import {describe, expect, it, vi} from "vitest"
import {panic} from "@opendaw/lib-std"
import {ProjectSkeleton} from "@opendaw/studio-adapters"

vi.hoisted(() => {
    Reflect.set(globalThis, "AudioWorkletNode", class {})
    Reflect.set(globalThis, "requestAnimationFrame", () => 0)
})

import {PluginPackages, Project} from "@opendaw/studio-core"
import {TarArchives} from "../../../../studio/core/src/plugins/TarArchives"
import {archive, encodeJson} from "../../../../studio/core/src/plugins/PluginArchives.test-helper"
import {loadFullEngine} from "../../../../studio/core-wasm/test/helpers/load-full-engine"
import {connectSyncToEngine} from "../../../../studio/core-wasm/test/helpers/connect-sync"
import {drainDeviceRequests, settleResources} from "../../../../studio/core-wasm/src/boot"
import {compileDeviceModule, fetchDeviceModule, pluginModuleAt} from "../../../../studio/core-wasm/src/engine-modules"
import {UpdateComparison} from "@/service/UpdateComparison"

const root = fileURLToPath(new URL("../../../../studio", import.meta.url))
const env = {
    audioContext: undefined!, audioWorklets: undefined!, sampleManager: {record: () => {}, remove: () => {}, invalidate: () => {}} as never,
    soundfontManager: {remove: () => {}, invalidate: () => {}} as never
} as never as Parameters<typeof Project.fromSkeleton>[0]

const Id = "acme.shape"

type Json = Record<string, unknown>

const packed = async (file: string, version: string): Promise<ArrayBuffer> => {
    const bytes = new Uint8Array(readFileSync(`${root}/stock-plugins/dist/odplug/${file}`)).slice().buffer
    const files = await TarArchives.unpack(bytes)
    const json = (name: string): Json => JSON.parse(new TextDecoder().decode(files.find(({path}) => path === name)?.bytes ?? panic(name)))
    const {boxType, module} = json("plugin.json")
    const schema: Json = JSON.parse(JSON.stringify(json("schema.json")).replaceAll(`"${boxType}"`, `"${Id}:DeviceBox"`))
    return new Uint8Array(archive([
        {path: "plugin.json", bytes: encodeJson({
            id: Id, key: Id, version, kind: "audio-effect", name: "Shape", icon: "Flask", brief: "b", description: "d", manual: "m",
            tags: ["test"], boxType: `${Id}:DeviceBox`, module
        })},
        {path: "schema.json", bytes: encodeJson(schema)},
        ...files.filter(({path}) => path === module)
    ])).slice().buffer
}

const Quanta = 400

const render: UpdateComparison.Render = async project => {
    const {engine, memory, link} = await loadFullEngine()
    const sync = connectSyncToEngine(engine, memory, project.boxGraph)
    await sync.settle(); engine.bind(); await sync.settle()
    engine.set_metronome_enabled(0)
    const failures: Array<string> = []
    const pending: Set<Promise<unknown>> = new Set()
    const drain = (): void => drainDeviceRequests(engine, memory, boxType =>
        compileDeviceModule(fetchDeviceModule(`${root}/core-wasm/dist`, boxType, [], pluginModuleAt(PluginPackages.moduleUrl))),
    link, pending, error => failures.push(String(error)), drain, () => {}, (_, reason) => failures.push(reason))
    drain()
    await settleResources(pending)
    engine.stop(); engine.play()
    const length = engine.output_len() >>> 0
    const out = new Float32Array(Quanta * length)
    for (const quantum of Array.from({length: Quanta}, (_, index) => index)) {
        engine.render()
        out.set(new Float32Array(memory.buffer, engine.output_ptr(), length), quantum * length)
    }
    return {frames: [out], failures}
}

describe("UpdateComparison", () => {
    const compare = async (older: ArrayBuffer, newer: ArrayBuffer) =>
        UpdateComparison.run(env, await UpdateComparison.odplug(env, older, newer), render)

    it("calls a rebuild of the same plugin the same sound", async () => {
        const [older, newer] = await Promise.all([packed("opendaw.fold-1.0.0.odplug", "1.0.0"), packed("opendaw.fold-1.0.0.odplug", "1.1.0")])
        const {cases} = await UpdateComparison.odplug(env, older, newer)
        expect(cases.map(({label}) => label)).toEqual(["Default settings", "Random settings 1", "Random settings 2", "Random settings 3", "Automation"])
        expect(await compare(older, newer)).toEqual({status: "same"})
    }, 120_000)
    it("hears another module under the same settings", async () => {
        const older = await packed("opendaw.fold-1.0.0.odplug", "2.0.0")
        const newer = await packed("opendaw.waveshaper-1.0.0.odplug", "2.1.0")
        const {status} = await compare(older, newer)
        expect(status).not.toBe("same")
    }, 120_000)
})

describe("the verdict", () => {
    const bytes = ProjectSkeleton.encode(ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false}).boxGraph)
    const sine = (gain: number): UpdateComparison.Rendering =>
        ({frames: [Float32Array.from({length: 64}, (_, index) => gain * Math.sin(index))], failures: []})
    // the renders in the order they are asked for: older, newer, older again, newer again, bypassed
    const verdict = (...renders: ReadonlyArray<UpdateComparison.Rendering>) => {
        const left = [...renders]
        return UpdateComparison.run(env, {
            cases: [{label: "Default settings", project: bytes}], update: async () => {}, bypass: () => {}
        }, async () => left.shift() ?? panic("one render too many"))
    }
    const failing: UpdateComparison.Rendering = {frames: [], failures: ["it trapped"]}
    const infinite: UpdateComparison.Rendering = {frames: [new Float32Array([0, Number.NaN])], failures: []}

    it("same, also with an inaudible difference", async () => {
        expect(await verdict(sine(0.5), sine(0.5), sine(0.5), sine(0.5), sine(0.2))).toEqual({status: "same"})
        expect(await verdict(sine(0.5), sine(0.5 + 5e-7), sine(0.5), sine(0.5), sine(0.2))).toEqual({status: "same"})
    })
    it("different: another level, another length, random, silent, no effect", async () => {
        expect(await verdict(sine(0.5), sine(0.51))).toMatchObject({status: "different", reason: "Default settings: differs by -40 dB"})
        expect(await verdict(sine(0.5), {frames: [], failures: []})).toMatchObject({status: "different"})
        expect(await verdict(sine(0.5), sine(0.5), sine(0.4))).toMatchObject({status: "different", reason: "Default settings: does not sound the same twice"})
        expect(await verdict(sine(0.5), sine(0.5), sine(0.5), sine(0.4))).toMatchObject({status: "different"})
        expect(await verdict(sine(0), sine(0), sine(0), sine(0), sine(0.5))).toMatchObject({status: "different", reason: "no test made the plugin sound"})
        expect(await verdict(sine(0.5), sine(0.5), sine(0.5), sine(0.5), sine(0.5))).toMatchObject({status: "different"})
    })
    it("broken: a failure or no numbers where the older version played", async () => {
        expect(await verdict(sine(0.5), failing)).toEqual({status: "broken", reason: "Default settings: it trapped"})
        expect(await verdict(sine(0.5), infinite)).toMatchObject({status: "broken"})
        expect(await verdict(failing, failing)).toMatchObject({status: "different"})
        expect(await verdict(infinite, sine(0.5))).toMatchObject({status: "different"})
    })
    it("reports every test project with both sounds, also after one that broke", async () => {
        const reports: Array<UpdateComparison.Report> = []
        const plans: Array<number> = []
        const left = [sine(0.5), failing, sine(0.5), sine(0.51), sine(0), sine(0), sine(0), sine(0), sine(0.5)]
        const result = await UpdateComparison.run(env, {
            cases: ["A", "B", "C"].map(label => ({label, project: bytes})), update: async () => {}, bypass: () => {}
        }, async () => left.shift() ?? panic("one render too many"), {onPlan: count => plans.push(count), onReport: report => reports.push(report)})
        expect(result).toEqual({status: "broken", reason: "A: it trapped"})
        expect(plans).toEqual([3])
        expect(reports.map(({label, status, reason}) => [label, status, reason])).toEqual([
            ["A", "broken", "it trapped"], ["B", "different", "differs by -40 dB"], ["C", "silent", ""]])
        expect(UpdateComparison.peakOf(reports[1].newer)).toBeGreaterThan(UpdateComparison.peakOf(reports[1].older))
    })
    it("broken: an update that is refused", async () => {
        const result = await UpdateComparison.run(env, {
            cases: [{label: "Preset Lead", project: bytes}], bypass: () => {}, update: async () => panic("a pointer has no place")
        }, async () => sine(0.5))
        expect(result).toEqual({status: "broken", reason: "Preset Lead: a pointer has no place"})
    })
})
