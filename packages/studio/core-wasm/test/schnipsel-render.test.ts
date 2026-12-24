// Schnipsel in the FULL engine: steps of several parts, motion, mutes, memories, jumps and the reverb reach the sound.
import {describe, expect, it} from "vitest"
import {asInstanceOf, int, isDefined, UUID} from "@opendaw/lib-std"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {PluginBoxes, PluginDevices, ProjectSkeleton} from "@opendaw/studio-adapters"
import {BooleanField, Float32Field, Int32Field} from "@opendaw/lib-box"
import {FieldKind} from "../src/engine-exports"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"

const STEP = 6000 // 48k, 120 bpm
const JUMP = 92

type Setup = { ints?: Readonly<Record<string, int>>, floats?: Readonly<Record<string, number>>,
    booleans?: Readonly<Record<string, boolean>>, jump?: int, steps?: int }

const render = async ({ints, floats, booleans, jump, steps = 16}: Setup): Promise<Float32Array> => {
    const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox, timelineBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    source.beginTransaction()
    timelineBox.loopArea.enabled.setValue(false)
    const unit = AudioUnitBox.create(source, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
        box.index.setValue(1)
    })
    const schnipsel = PluginDevices.createInstrument(source, "SchnipselDeviceBox", UUID.generate(), box => box.host.refer(unit.input))
    Object.entries({...floats}).forEach(([path, value]) => asInstanceOf(PluginBoxes.fieldAt(schnipsel, path), Float32Field).setValue(value))
    Object.entries(ints ?? {}).forEach(([path, value]) => asInstanceOf(PluginBoxes.fieldAt(schnipsel, path), Int32Field).setValue(value))
    Object.entries(booleans ?? {}).forEach(([path, value]) => asInstanceOf(PluginBoxes.fieldAt(schnipsel, path), BooleanField).setValue(value))
    source.endTransaction()
    const {engine, memory} = await loadFullEngine()
    const sync = connectSyncToEngine(engine, memory, source)
    await sync.settle(); engine.bind(); await sync.settle()
    engine.set_metronome_enabled(0)
    if (isDefined(jump)) {
        const pointer = engine.input_reserve(16)
        new Uint8Array(memory.buffer, pointer, 16).set(schnipsel.address.uuid)
        engine.override_device_field(pointer, JUMP, FieldKind.Float, new Uint32Array(Float32Array.of(jump).buffer)[0])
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

// a rim shot, short enough to end within its step
const RIM = "patterns.0.steps.3"
const move = (part: int, slot: int, knob: int, unit: number): int => (Math.round(unit * 1022) + 1) | knob << 10 | slot << 14 | part << 18

describe("Schnipsel", () => {
    it("plays the steps of its parts, a muted one not", async () => {
        const ints = {[RIM]: 1 | 1 << 6, "patterns.0.steps.0": 1 << 8}
        const levels = peaks(await render({ints}))
        expect([levels[0], levels[6], levels[8]].every(level => level > 0.1)).toBe(true)
        expect(levels[4]).toBeLessThan(0.01)
        const muted = peaks(await render({ints, booleans: {"part4Mute": true}}))
        expect(muted[0]).toBeLessThan(0.001)
        expect(muted[8]).toBeGreaterThan(0.1)
    })
    it("moves a knob on its step until the next hit", async () => {
        const ints = {[RIM]: 0b1000100010001, "patterns.0.motion.5": move(3, 4, 7, 0)}
        const levels = peaks(await render({ints}))
        expect(levels[4]).toBeLessThan(0.001)
        expect(levels[8]).toBeGreaterThan(0.1)
        expect(peaks(await render({ints, booleans: {motion: false}}))[4]).toBeGreaterThan(0.1)
    })
    it("plays a chain, the second sequence with the level it was saved with", async () => {
        const levels = peaks(await render({
            steps: 32, ints: {chain: 2, [RIM]: 1, "patterns.1.steps.3": 1 << 2 | 1 << 4, "patterns.1.sound.14": 1 << 10}
        }))
        expect(levels[0]).toBeGreaterThan(0.1)
        expect(levels[18]).toBeLessThan(0.001)
    })
    it("plays a pad, a second sequence with the sound it was saved with", async () => {
        const levels = peaks(await render({
            steps: 32, ints: {chain: 2, part4Sample: 91, [RIM]: 1, "patterns.1.steps.3": 1 << 4, "patterns.1.sources.3": 62}
        }))
        expect(levels[4]).toBeGreaterThan(0.05)
        expect(levels[20]).toBeGreaterThan(0.1)
        expect(levels[23]).toBeLessThan(0.01)
    })
    it("starts at the step it jumps to", async () => {
        const levels = peaks(await render({ints: {[RIM]: 1 << 5}, jump: 6}))
        expect(levels[0]).toBeGreaterThan(0.1)
        expect(levels[5]).toBeLessThan(0.01)
    })
    it("rings on in the reverb, the isolator turns the treble off", async () => {
        const ring = async (part4Reverb: boolean) => peaks(await render({ints: {[RIM]: 1}, floats: {reverbMix: 0.8}, booleans: {part4Reverb}}))
        expect((await ring(false))[3]).toBeLessThan(0.0001)
        const wet = (await ring(true))[3]
        expect(wet).toBeGreaterThan(0.005)
        expect(wet).toBeLessThan(0.5)
        const hats = {ints: {"patterns.0.steps.8": 1}}
        expect(peaks(await render({...hats, floats: {treble: -36}}))[0]).toBeLessThan(peaks(await render(hats))[0] * 0.5)
    })
})
