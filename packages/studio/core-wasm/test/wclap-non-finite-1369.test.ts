// Live errors 1369-1371: a WebCLAP effect wrote NaN while its parameter was dragged. The engine reported it as a
// fatal error and restarted, and the saved plugin state failed again. A WebCLAP's non-finite output is now silenced
// and the plugin reset, with one notice, and the engine keeps running.
import {describe, expect, it} from "vitest"
import * as path from "node:path"
import {readFileSync} from "node:fs"
import {UUID} from "@opendaw/lib-std"
import {WclapDeviceBox} from "@opendaw/studio-boxes"
import type {EngineNotice, WclapBundle, WclapStatus} from "@opendaw/studio-adapters"
import {buildEffectProject} from "./helpers/effect-harness"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"
import {takeNotices, takeReportMessage} from "../src/engine-exports"

const NON_FINITE = "test.non-finite"
const bundle: WclapBundle = {files: [{path: "module.wasm", bytes: new Uint8Array(readFileSync(path.resolve(__dirname, "assets", "non-finite.wasm")))}]}

describe("a WebCLAP that writes non-finite samples (live errors 1369-1371)", () => {
    it("is silenced and reset with one notice instead of failing the engine", async () => {
        const device = {uuid: ""}
        const graph = buildEffectProject(0.3, (source, unit) => {
            const box = WclapDeviceBox.create(source, UUID.generate(), box => {
                box.host.refer(unit.audioEffects)
                box.index.setValue(0)
                box.url.setValue("non-finite")
                box.clapId.setValue(NON_FINITE)
            })
            device.uuid = UUID.toString(box.address.uuid)
            return box
        })
        const statuses: Array<WclapStatus> = []
        const loads: Array<Promise<unknown>> = []
        const {engine, memory} = await loadFullEngine(48000, () => {}, () => null, {
            loadBundle: () => Promise.resolve(bundle),
            sendStatus: (_uuid, status) => statuses.push(status),
            track: promise => loads.push(promise)
        })
        const sync = connectSyncToEngine(engine, memory, graph)
        await sync.settle(); engine.bind(); await sync.settle()
        engine.set_metronome_enabled(0)
        engine.stop(); engine.play()
        const notices: Array<EngineNotice> = [...takeNotices(engine, memory)]
        const reports: Array<string> = []
        const length = engine.output_len() >>> 0
        const finite = {all: true}
        const render = (count: number): void => {
            for (let quantum = 0; quantum < count; quantum++) {
                engine.render()
                const output = new Float32Array(memory.buffer, engine.output_ptr(), length)
                if (!output.every(sample => Number.isFinite(sample))) {finite.all = false}
                notices.push(...takeNotices(engine, memory))
                takeReportMessage(engine, memory).ifSome(message => reports.push(message))
            }
        }
        for (let attempt = 0; attempt < 100 && !statuses.some(({state}) => state === "ready"); attempt++) {
            render(8)
            await Promise.all(loads)
            await new Promise(resolve => setTimeout(resolve, 5))
        }
        expect(statuses.some(({state}) => state === "ready")).toBe(true)
        render(400)
        expect(reports).toEqual([])
        expect(notices).toEqual([{type: "plugin-non-finite", device: device.uuid}])
        expect(finite.all).toBe(true)
    }, 60000)
})
