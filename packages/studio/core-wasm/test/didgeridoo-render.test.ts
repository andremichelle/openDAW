// Didgeridoo in the FULL engine: a finger on the mouth sounds, a note sounds in its pitch and a stop ends all.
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
    const didgeridoo = PluginDevices.createInstrument(source, "DidgeridooDeviceBox", UUID.generate(), box => box.host.refer(unit.input))
    Object.entries({decay: 0, reverb: 0, ...floats}).forEach(([path, value]) => asInstanceOf(PluginBoxes.fieldAt(didgeridoo, path), Float32Field).setValue(value))
    source.endTransaction()
    const {engine, memory} = await loadFullEngine()
    const sync = connectSyncToEngine(engine, memory, source)
    await sync.settle(); engine.bind(); await sync.settle()
    engine.set_metronome_enabled(0)
    if (isDefined(held)) {
        const pointer = engine.input_reserve(16)
        new Uint8Array(memory.buffer, pointer, 16).set(didgeridoo.address.uuid)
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
const quiet = {breath: 0, swell: 0, depth: 0}

describe("Didgeridoo", () => {
    it("is silent until something touches it", async () => {
        expect(Math.max(...peaks(await render({floats: quiet})))).toBe(0)
    })
    it("sounds under a finger", async () => {
        const levels = peaks(await render({floats: quiet, held: 1}))
        expect(levels[12]).toBeGreaterThan(0.05)
        expect(Math.max(...levels)).toBeLessThan(1)
    })
    it("gets brighter with the tongue", async () => {
        const [dark, bright] = await Promise.all([0, 1].map(tongue => render({floats: {...quiet, tongue, open: 0.8}, held: 1})))
        const high = (samples: Float32Array) => [27, 28, 29, 30, 31].reduce((sum, harmonic) => sum + at(samples.subarray(STEP * 8), 73.42 * harmonic), 0)
        expect(high(bright)).toBeGreaterThan(high(dark) * 3)
    })
})
