// Obertongesang in the FULL engine: a finger sounds and the overtone stands out of its neighbours.
import {describe, expect, it} from "vitest"
import {asInstanceOf, int, isDefined, UUID} from "@opendaw/lib-std"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {PluginBoxes, PluginDevices, ProjectSkeleton} from "@opendaw/studio-adapters"
import {Float32Field} from "@opendaw/lib-box"
import {FieldKind} from "../src/engine-exports"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"

const STEP = 6000 // 48k, 120 bpm
const HELD = 90 // the finger

type Setup = { floats?: Readonly<Record<string, number>>, held?: number, steps?: int }

const render = async ({floats, held, steps = 16}: Setup): Promise<Float32Array> => {
    const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox, timelineBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    source.beginTransaction()
    timelineBox.loopArea.enabled.setValue(false)
    const unit = AudioUnitBox.create(source, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
        box.index.setValue(1)
    })
    const obertongesang = PluginDevices.createInstrument(source, "ObertongesangDeviceBox", UUID.generate(), box => box.host.refer(unit.input))
    Object.entries({decay: 0, reverb: 0, ...floats}).forEach(([path, value]) => asInstanceOf(PluginBoxes.fieldAt(obertongesang, path), Float32Field).setValue(value))
    source.endTransaction()
    const {engine, memory} = await loadFullEngine()
    const sync = connectSyncToEngine(engine, memory, source)
    await sync.settle(); engine.bind(); await sync.settle()
    engine.set_metronome_enabled(0)
    if (isDefined(held)) {
        const pointer = engine.input_reserve(16)
        new Uint8Array(memory.buffer, pointer, 16).set(obertongesang.address.uuid)
        engine.override_device_field(pointer, HELD, FieldKind.Float, new Uint32Array(Float32Array.of(held).buffer)[0])
    }
    const half = (engine.output_len() >>> 0) >>> 1
    engine.stop(); engine.play()
    const quanta = Math.ceil(steps * STEP / half)
    const left = new Float32Array(quanta * half)
    for (let index = 0; index < quanta; index++) {
        engine.render()
        left.set(new Float32Array(memory.buffer, engine.output_ptr(), half), index * half)
    }
    sync.close()
    return left
}

const peaks = (samples: Float32Array): ReadonlyArray<number> => Array.from({length: Math.floor(samples.length / STEP)}, (_, step) =>
    samples.subarray(step * STEP, (step + 1) * STEP).reduce((peak, value) => Math.max(peak, Math.abs(value)), 0))

const at = (samples: Float32Array, frequency: number): number => {
    const [cosine, sine] = samples.reduce(([cosine, sine], value, index) => {
        const angle = Math.PI * 2 * frequency * index / 48000
        return [cosine + value * Math.cos(angle), sine + value * Math.sin(angle)]
    }, [0, 0])
    return Math.hypot(cosine, sine)
}
const quiet = {breath: 0, swell: 0}

describe("Obertongesang", () => {
    it("is silent until something touches it", async () => {
        expect(Math.max(...peaks(await render({floats: quiet})))).toBe(0)
    })
    it("sounds under a finger", async () => {
        const levels = peaks(await render({floats: quiet, held: 1}))
        expect(levels[12]).toBeGreaterThan(0.05)
        expect(Math.max(...levels)).toBeLessThan(1)
    })
    it("lifts the chosen harmonic out of its neighbours", async () => {
        const samples = (await render({floats: {...quiet, size: 0, focus: 0.9, overtone: 10}, held: 1})).subarray(STEP * 8)
        const [below, lifted, above] = [9, 10, 11].map(harmonic => at(samples, 130.81 * harmonic))
        expect(lifted).toBeGreaterThan(below * 3)
        expect(lifted).toBeGreaterThan(above * 3)
    })
})
