// An offline render starts when the plugins play as intended (plans/opendaw-plugins.md, step 6): the settle quanta
// before a render let the Convolver hand its impulse response to its worker, the render waits for the job, and the
// first real block plays the full impulse response. The control engine has no workers and loads the impulse response
// in the device over many quanta, so it gets a long pre-roll. Both stop (the convolution history clears) and render
// from the start: the outputs must be bit identical from the first quantum. The render loop is synchronous, a job
// that was not waited for never arrives, so a match proves the settle quanta submitted it.
import {describe, expect, it} from "vitest"
import {UUID} from "@opendaw/lib-std"
import {AudioFileBox} from "@opendaw/studio-boxes"
import type {BoxGraph} from "@opendaw/lib-box"
import {allFinite, buildEffectProject, peakOf} from "./helpers/effect-harness"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"
import {settleCompensation} from "../src/engine-exports"
import {PluginDevices} from "@opendaw/studio-adapters"
import {DeviceFields, BooleanField, Float32Field, PointerField} from "@opendaw/lib-box"

const SAMPLE_RATE = 48000
const IR_RATE = 44100
const IR_FRAMES = 3 * IR_RATE

const project = (): BoxGraph =>
    buildEffectProject(0.3, (source, unit) => {
        const file = AudioFileBox.create(source, UUID.generate(), fileBox => {
            fileBox.startInSeconds.setValue(0.0)
            fileBox.endInSeconds.setValue(IR_FRAMES / IR_RATE)
            fileBox.fileName.setValue("ir.wav")
        })
        return PluginDevices.createEffect(source, "ConvolverDeviceBox", UUID.generate(), box => {
            box.host.refer(unit.audioEffects)
            box.index.setValue(0)
            DeviceFields.typed(box, "wet", Float32Field).setValue(0.0)
            DeviceFields.typed(box, "dry", Float32Field).setValue(-100.0)
            DeviceFields.typed(box, "normalize", BooleanField).setValue(false) // the gain is unity on both paths, the comparison is about the spectra
            DeviceFields.typed(box, "file", PointerField).refer(file)
        })
    })

const impulseResponse = (): [Float32Array, Float32Array] => {
    const planes: [Float32Array, Float32Array] = [new Float32Array(IR_FRAMES), new Float32Array(IR_FRAMES)]
    let seed = 0x2468ace0
    planes.forEach(plane => plane.forEach((_, frame) => {
        seed = (seed * 1664525 + 1013904223) >>> 0
        plane[frame] = (seed / 0x100000000 * 2 - 1) * Math.exp(-frame / 20000)
    }))
    return planes
}

// "worker": settle quanta, then the jobs. "no-wait": the same without waiting for the jobs. "long": a long pre-roll
// without workers, the load in the device completes
const render = async (preroll: "worker" | "no-wait" | "long", quanta: number): Promise<Float32Array> => {
    const jobs = preroll !== "long"
    const {engine, memory, jobBridges} = await loadFullEngine(SAMPLE_RATE, undefined, undefined, undefined, undefined,
        undefined, undefined, jobs)
    const sync = connectSyncToEngine(engine, memory, project())
    await sync.settle(); engine.bind(); await sync.settle()
    const planes = impulseResponse()
    for (; ;) {
        const handle = engine.sample_take_request(engine.input_reserve(16))
        if (handle < 0) {break}
        const pointer = engine.sample_allocate(handle, 2 * IR_FRAMES * 4)
        planes.forEach((plane, channel) => new Float32Array(memory.buffer, pointer + channel * IR_FRAMES * 4, IR_FRAMES).set(plane))
        engine.sample_set_ready(handle, IR_FRAMES, 2, IR_RATE)
    }
    engine.set_metronome_enabled(0)
    if (preroll !== "long") {
        // as the offline renderer: the settle quanta, then the jobs they submitted
        settleCompensation(engine, SAMPLE_RATE, 0, false, () => engine.render())
        if (preroll === "worker") {await jobBridges.settled()}
    } else {
        engine.pause()
        for (let quantum = 0; quantum < 200; quantum++) {engine.render()}
        engine.stop()
        engine.set_position(0)
    }
    engine.play()
    const length = engine.output_len() >>> 0
    const out = new Float32Array(quanta * length)
    for (let quantum = 0; quantum < quanta; quantum++) {
        engine.render()
        out.set(new Float32Array(memory.buffer, engine.output_ptr(), length), quantum * length)
    }
    return out
}

describe("Convolver on its worker in an offline render", () => {
    it("plays the full impulse response from the first block, bit identical to a load in the device", async () => {
        const viaWorker = await render("worker", 400)
        const inDevice = await render("long", 400)
        expect(allFinite(viaWorker)).toBe(true)
        expect(peakOf(viaWorker)).toBeGreaterThan(0.001)
        const firstDifference = viaWorker.findIndex((value, index) => Object.is(value, inDevice[index]) === false)
        expect(firstDifference).toBe(-1)
    }, 60000)

    // a render loop runs synchronously, a job it does not wait for never arrives: the wet signal stays silent
    it("plays no impulse response when the render does not wait for the job (the comparison can fail)", async () => {
        const unwaited = await render("no-wait", 400)
        expect(peakOf(unwaited)).toBeLessThan(1e-5) // the dry path at -100 dB
    }, 60000)
})
