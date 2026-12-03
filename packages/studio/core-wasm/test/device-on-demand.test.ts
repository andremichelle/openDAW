// Devices on demand (plans/opendaw-plugins.md, step 1): an engine booted without the Fold module meets a Fold box,
// asks for it once, links it late and then renders exactly as an engine that linked Fold at boot.
import * as path from "node:path"
import {readFileSync} from "node:fs"
import {describe, expect, it} from "vitest"
import {isAbsent, Nullable, UUID} from "@opendaw/lib-std"
import {FoldDeviceBox} from "@opendaw/studio-boxes"
import {buildEffectProject, peakOf, renderEffect} from "./helpers/effect-harness"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"
import {drainDeviceRequests, settleResources} from "../src/boot"
import {DEVICES} from "../src/engine-modules"

const DIST = path.resolve(__dirname, "../dist")
const QUANTA = 32

const foldProject = () => buildEffectProject(0.3, (source, unit) => FoldDeviceBox.create(source, UUID.generate(), box => {
    box.host.refer(unit.audioEffects)
    box.index.setValue(0)
    box.drive.setValue(30.0)
    box.overSampling.setValue(0)
    box.volume.setValue(0.0)
}))

const fetchStock = (requested: Array<string>) => async (boxType: string): Promise<Nullable<ArrayBuffer>> => {
    requested.push(boxType)
    const device = DEVICES.find(entry => entry.boxType === boxType)
    if (isAbsent(device)) {return null}
    const bytes = readFileSync(path.join(DIST, device.url.slice(1)))
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

describe("devices on demand", () => {
    it("links a device the engine met after boot and renders as if it was linked at boot", async () => {
        const {engine, memory, link} = await loadFullEngine(48000, () => {}, () => null, {}, [], undefined,
            new Set(["FoldDeviceBox"]))
        const sync = connectSyncToEngine(engine, memory, foldProject())
        await sync.settle(); engine.bind(); await sync.settle()
        engine.set_metronome_enabled(0)
        const len = engine.output_len() >>> 0
        const render = (): Float32Array => {
            engine.stop(); engine.play()
            const out = new Float32Array(QUANTA * len)
            for (let quantum = 0; quantum < QUANTA; quantum++) {
                engine.render()
                out.set(new Float32Array(memory.buffer, engine.output_ptr(), len), quantum * len)
            }
            return out
        }
        const dry = render()
        expect(peakOf(dry)).toBeLessThan(0.31) // the chain plays without the missing effect
        const requested: Array<string> = []
        const pending: Set<Promise<unknown>> = new Set()
        const errors: Array<unknown> = []
        const drain = (): void => drainDeviceRequests(engine, memory, fetchStock(requested), link, pending,
            error => errors.push(error), drain, () => {})
        drain()
        await settleResources(pending)
        expect(errors).toEqual([])
        expect(requested).toEqual(["FoldDeviceBox"])
        const late = render()
        const eager = await renderEffect(foldProject(), QUANTA)
        expect(peakOf(late)).toBeGreaterThan(0.3) // the fold lifts the level
        expect(Array.from(late)).toEqual(Array.from(eager))
    }, 30000)

    it("waits for loads that start while it waits, as a linked device asking for its samples", async () => {
        const pending: Set<Promise<unknown>> = new Set()
        const order: Array<string> = []
        const track = (promise: Promise<unknown>): void => {
            pending.add(promise)
            promise.finally(() => pending.delete(promise))
        }
        track(new Promise<void>(resolve => setTimeout(() => {
            order.push("device")
            track(new Promise<void>(inner => setTimeout(() => {
                order.push("sample")
                inner()
            }, 10)))
            resolve()
        }, 10)))
        await settleResources(pending)
        order.push("settled")
        expect(order).toEqual(["device", "sample", "settled"])
    })
})
