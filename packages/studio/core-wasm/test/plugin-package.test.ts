// Fold from its .odplug (plans/opendaw-plugin-fold.md, step 7): the engine asks for Fold's module, the studio's
// PluginPackages answers from the archive, and the engine renders bit identical to Fold linked from its unpacked file.
import * as path from "node:path"
import {readFileSync} from "node:fs"
import {describe, expect, it} from "vitest"
import {PluginPackages} from "../../core/src/plugins/PluginPackages"
import {createFold} from "./helpers/fold-box"
import {buildEffectProject, peakOf, renderEffect} from "./helpers/effect-harness"
import {loadFullEngine, PLUGINS_DIST} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"
import {drainDeviceRequests, settleResources} from "../src/boot"
import {fetchDeviceModule} from "../src/engine-modules"

const DIST = path.resolve(__dirname, "../dist")
const ODPLUG = path.resolve(PLUGINS_DIST, "../odplug/opendaw.fold-1.0.0.odplug")
const QUANTA = 32

const foldProject = () => buildEffectProject(0.3, (source, unit) =>
    createFold(source, unit.audioEffects, {drive: 30.0, overSampling: 0, volume: 0.0}))

describe("a plugin from its .odplug", () => {
    it("refuses a stock plugin's module while no plugins are served", async () => {
        await expect(fetchDeviceModule(DIST, "FoldDeviceBox")).rejects.toThrow(/No plugins are served, 'FoldDeviceBox'/)
        expect(await fetchDeviceModule(DIST, "acme.none:NoDeviceBox")).toBeNull()
    })
    it("renders Fold from the archive bit identical to Fold from its unpacked file", async () => {
        const bytes = readFileSync(ODPLUG)
        const fold = await PluginPackages.install(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
        expect(fold.source).toBe("packed")
        const {engine, memory, link} = await loadFullEngine(48000, () => {}, () => null, {}, [], undefined,
            new Set(["FoldDeviceBox"]))
        const sync = connectSyncToEngine(engine, memory, foldProject())
        await sync.settle(); engine.bind(); await sync.settle()
        engine.set_metronome_enabled(0)
        const requested: Array<string> = []
        const pending: Set<Promise<unknown>> = new Set()
        const errors: Array<unknown> = []
        const drain = (): void => drainDeviceRequests(engine, memory, boxType => {
            requested.push(boxType)
            return fetchDeviceModule(DIST, boxType, [], PluginPackages.moduleUrl)
        }, link, pending, error => errors.push(error), drain, () => {})
        drain()
        await settleResources(pending)
        expect(errors).toEqual([])
        expect(requested).toEqual(["FoldDeviceBox"])
        const len = engine.output_len() >>> 0
        engine.stop(); engine.play()
        const packed = new Float32Array(QUANTA * len)
        for (let quantum = 0; quantum < QUANTA; quantum++) {
            engine.render()
            packed.set(new Float32Array(memory.buffer, engine.output_ptr(), len), quantum * len)
        }
        const unpacked = await renderEffect(foldProject(), QUANTA)
        expect(peakOf(packed)).toBeGreaterThan(0.3)
        expect(Array.from(packed)).toEqual(Array.from(unpacked))
    }, 30000)
})
