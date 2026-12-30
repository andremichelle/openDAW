// plans/plugin-versions.md section 1: two versions of one plugin in one project, each with its own module, and a device that moves
// from one to the other. The versions are the stock plugins Fold and Waveshaper packed under one id, so the engine must match them
import * as path from "node:path"
import {readFileSync} from "node:fs"
import {beforeAll, describe, expect, it} from "vitest"
import {isDefined, panic, Procedure, UUID} from "@opendaw/lib-std"
import {Box, BoxGraph, DeviceFields, Float32Field, StringField} from "@opendaw/lib-box"
import {PluginDevices, PluginManifest, PluginReplacement} from "@opendaw/studio-adapters"
import {PluginPackages} from "../../core/src/plugins/PluginPackages"
import {TarArchives} from "../../core/src/plugins/TarArchives"
import {archive, bufferOf, encodeJson} from "../../core/src/plugins/PluginArchives.test-helper"
import {allFinite, buildEffectProject, peakOf} from "./helpers/effect-harness"
import {createFold} from "./helpers/fold-box"
import {createWaveshaper} from "./helpers/waveshaper-box"
import {loadFullEngine, PLUGINS_DIST} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"
import {drainDeviceRequests, settleResources} from "../src/boot"
import {compileDeviceModule, fetchDeviceModule, pluginModuleAt} from "../src/engine-modules"

const DIST = path.resolve(__dirname, "../dist")
const ODPLUGS = path.resolve(PLUGINS_DIST, "../odplug")
const QUANTA = 32
const Id = "acme.shape"

const repack = async (file: string, version: string): Promise<PluginManifest> => {
    const files = await TarArchives.unpack(bufferOf(new Uint8Array(readFileSync(path.join(ODPLUGS, file)))))
    const json = (name: string) => JSON.parse(new TextDecoder().decode(files.find(({path}) => path === name)?.bytes ?? panic(name)))
    const {boxType, module} = json("plugin.json")
    const text = JSON.stringify(json("schema.json")).replaceAll(`"${boxType}"`, `"${Id}:DeviceBox"`)
    const {manifest} = await PluginPackages.install(bufferOf(archive([
        {path: "plugin.json", bytes: encodeJson({
            id: Id, key: Id, version, kind: "audio-effect", name: "Shape", icon: "Flask", brief: "b", description: "d", manual: "m",
            tags: ["test"], boxType: `${Id}:DeviceBox`, module
        })},
        {path: "schema.json", bytes: new TextEncoder().encode(text)},
        ...files.filter(({path}) => path === module)
    ])))
    return manifest
}

const Fold = {drive: 24.0, overSampling: 0, volume: -6.0}
const Shaper = {equation: "tanh", inputGain: 9.0, outputGain: -3.0, mix: 1.0} as const

// renders `source`, `edit` runs in a transaction before quantum `at`
const render = async (source: BoxGraph, edit?: Procedure<void>, at: number = 0) => {
    const {engine, memory, link} = await loadFullEngine()
    const sync = connectSyncToEngine(engine, memory, source)
    await sync.settle(); engine.bind(); await sync.settle()
    engine.set_metronome_enabled(0)
    const requested: Array<string> = []
    const errors: Array<unknown> = []
    const pending: Set<Promise<unknown>> = new Set()
    const drain = (): void => drainDeviceRequests(engine, memory, boxType => {
        requested.push(boxType)
        return compileDeviceModule(fetchDeviceModule(DIST, boxType, [], pluginModuleAt(PluginPackages.moduleUrl)))
    }, link, pending, error => errors.push(error), drain, () => {})
    drain()
    await settleResources(pending)
    const length = engine.output_len() >>> 0
    engine.stop(); engine.play()
    const out = new Float32Array(QUANTA * length)
    for (const quantum of Array.from({length: QUANTA}, (_, index) => index)) {
        if (isDefined(edit) && quantum === at) {
            source.beginTransaction()
            edit()
            source.endTransaction()
            await sync.settle()
            drain()
            await settleResources(pending)
        }
        engine.render()
        out.set(new Float32Array(memory.buffer, engine.output_ptr(), length), quantum * length)
    }
    expect(errors).toEqual([])
    return {out, requested, length}
}

describe("two versions of a plugin in the engine", () => {
    const versions: { fold: PluginManifest, shaper: PluginManifest } = {fold: undefined!, shaper: undefined!}
    beforeAll(async () => {
        versions.fold = await repack("opendaw.fold-1.0.0.odplug", "1.0.0")
        versions.shaper = await repack("opendaw.waveshaper-1.0.0.odplug", "2.0.0")
    })
    const float = (box: Parameters<typeof DeviceFields.typed>[0], name: string, value: number): void =>
        DeviceFields.typed(box, name, Float32Field).setValue(value)
    const fold = (graph: BoxGraph, host: Parameters<typeof createFold>[1], index: number): Box =>
        PluginDevices.createEffect(graph, versions.fold.boxType, UUID.generate(), box => {
            box.host.refer(host)
            box.index.setValue(index)
            float(box, "drive", Fold.drive)
            float(box, "volume", Fold.volume)
        })
    const shaper = (graph: BoxGraph, host: Parameters<typeof createFold>[1], index: number): Box =>
        PluginDevices.createEffect(graph, versions.shaper.boxType, UUID.generate(), box => {
            box.host.refer(host)
            box.index.setValue(index)
            DeviceFields.typed(box, "equation", StringField).setValue(Shaper.equation)
            float(box, "inputGain", Shaper.inputGain)
            float(box, "outputGain", Shaper.outputGain)
            float(box, "mix", Shaper.mix)
        })

    it("sound one after the other as the stock plugins they are made of", async () => {
        const both = await render(buildEffectProject(0.3, (graph, {audioEffects}) => {
            fold(graph, audioEffects, 0)
            return shaper(graph, audioEffects, 1)
        }))
        const stock = await render(buildEffectProject(0.3, (graph, {audioEffects}) => {
            createFold(graph, audioEffects, Fold)
            const box = createWaveshaper(graph, audioEffects, Shaper)
            box.index.setValue(1)
            return box
        }))
        expect(both.requested.toSorted()).toEqual([versions.fold.boxType, versions.shaper.boxType].toSorted())
        expect(stock.requested).toEqual([])
        expect(peakOf(both.out)).toBeGreaterThan(0.1)
        expect(Array.from(both.out)).toEqual(Array.from(stock.out))
    }, 30000)

    it("gives a device that moves to the other version that version's module", async () => {
        const graph = buildEffectProject(0.3, (graph, {audioEffects}) => fold(graph, audioEffects, 0))
        const device = graph.boxes().find(({name}) => name === versions.fold.boxType) ?? panic("no device")
        const moved = await render(graph, () => {PluginReplacement.replace(graph, [device], versions.shaper)}, 16)
        const alone = await render(buildEffectProject(0.3, (graph, {audioEffects}) => fold(graph, audioEffects, 0)))
        expect(moved.requested).toEqual([versions.fold.boxType, versions.shaper.boxType])
        const half = 16 * moved.length
        expect(Array.from(moved.out.subarray(0, half))).toEqual(Array.from(alone.out.subarray(0, half)))
        expect(allFinite(moved.out)).toBe(true)
        expect(peakOf(moved.out.subarray(half))).toBeGreaterThan(0.01)
        expect(Array.from(moved.out.subarray(half))).not.toEqual(Array.from(alone.out.subarray(half)))
    }, 30000)
})
