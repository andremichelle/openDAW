// Wumms in the FULL engine: steps, accent, motion, chain and held touch effects reach the sound.
import {describe, expect, it} from "vitest"
import {asInstanceOf, int, isDefined, UUID} from "@opendaw/lib-std"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {PluginBoxes, PluginDevices, ProjectSkeleton} from "@opendaw/studio-adapters"
import {Float32Field, Int32Field} from "@opendaw/lib-box"
import {FieldKind} from "../src/engine-exports"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"

const STEP = 6000 // 48k, 120 bpm
const ON = 1
const ACCENT = 1 << 1
const HELD = 90
const ROLL = 1 << 2 // a hit on every step
const MUTE = 1 << 15

type Setup = { ints?: Readonly<Record<string, int>>, floats?: Readonly<Record<string, number>>, held?: int, steps?: int }

const render = async ({ints, floats, held, steps = 16}: Setup): Promise<Float32Array> => {
    const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox, timelineBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    source.beginTransaction()
    timelineBox.loopArea.enabled.setValue(false)
    const unit = AudioUnitBox.create(source, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
        box.index.setValue(1)
    })
    const wumms = PluginDevices.createInstrument(source, "WummsDeviceBox", UUID.generate(), box => box.host.refer(unit.input))
    Object.entries({decay: 0.1, ...floats}).forEach(([path, value]) => asInstanceOf(PluginBoxes.fieldAt(wumms, path), Float32Field).setValue(value))
    Object.entries(ints ?? {}).forEach(([path, value]) => asInstanceOf(PluginBoxes.fieldAt(wumms, path), Int32Field).setValue(value))
    source.endTransaction()
    const {engine, memory} = await loadFullEngine()
    const sync = connectSyncToEngine(engine, memory, source)
    await sync.settle(); engine.bind(); await sync.settle()
    engine.set_metronome_enabled(0)
    if (isDefined(held)) {
        const pointer = engine.input_reserve(16)
        new Uint8Array(memory.buffer, pointer, 16).set(wumms.address.uuid)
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
const crossings = (samples: Float32Array, step: int): int => samples.subarray(step * STEP + 1000, (step + 1) * STEP)
    .reduce((count, value, index, all) => index > 0 && all[index - 1] <= 0 && value > 0 ? count + 1 : count, 0)

describe("Wumms", () => {
    it("plays its steps, accents louder", async () => {
        const levels = peaks(await render({ints: {"patterns.0.steps.0": ON, "patterns.0.steps.6": ON | ACCENT}}))
        expect(levels[0]).toBeGreaterThan(0.1)
        expect(levels[6]).toBeGreaterThan(levels[0] * 1.2)
        expect(levels[4]).toBeLessThan(levels[0] * 0.1)
    })
    it("moves the pitch with the motion sequence", async () => {
        const samples = await render({
            floats: {pitch: 12, bend: 0, decay: 0.6, drive: 0, tone: 1},
            // the pitch of step 8 at its top
            ints: {"patterns.0.steps.0": ON, "patterns.0.steps.8": ON, [`patterns.0.motion.${8 * 3}`]: 1023}
        })
        expect(crossings(samples, 8)).toBeGreaterThan(crossings(samples, 0) * 10)
    })
    it("plays a chain, the second sequence with the knobs it was saved with", async () => {
        const top = 1023
        const samples = await render({
            steps: 32, floats: {pitch: 12, bend: 0, decay: 0.6, drive: 0, tone: 1},
            ints: {chain: 2, "patterns.0.steps.0": ON, "patterns.1.steps.2": ON, "patterns.1.sound.0": top}
        })
        const levels = peaks(samples)
        expect(levels[18]).toBeGreaterThan(0.1)
        expect(levels[16]).toBeLessThan(0.05)
        expect(crossings(samples, 18)).toBeGreaterThan(crossings(samples, 0) * 10)
    })
    it("rolls and mutes while a touch effect is held", async () => {
        const rolled = peaks(await render({held: ROLL}))
        expect(rolled.every(level => level > 0.1)).toBe(true)
        const muted = peaks(await render({held: MUTE, ints: {"patterns.0.steps.4": ON}}))
        expect(Math.max(...muted)).toBeLessThan(0.001)
    })
})
