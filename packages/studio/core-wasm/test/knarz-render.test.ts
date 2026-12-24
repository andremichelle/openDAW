// Knarz in the FULL engine: its three sequences, their grouping, slides and mutes reach the sound.
import {describe, expect, it} from "vitest"
import {asInstanceOf, int, UUID} from "@opendaw/lib-std"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {PluginBoxes, PluginDevices, ProjectSkeleton} from "@opendaw/studio-adapters"
import {BooleanField, Int32Field} from "@opendaw/lib-box"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"

const STEP = 6000 // 48k, 120 bpm
const ON = 1
const SLIDE = 1 << 2
const note = (semitones: int): int => ON | semitones << 8

const render = async (ints: Readonly<Record<string, int>>, booleans: Readonly<Record<string, boolean>> = {}): Promise<Float32Array> => {
    const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox, timelineBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    source.beginTransaction()
    timelineBox.loopArea.enabled.setValue(false)
    const unit = AudioUnitBox.create(source, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
        box.index.setValue(1)
    })
    const knarz = PluginDevices.createInstrument(source, "KnarzDeviceBox", UUID.generate(), box => box.host.refer(unit.input))
    Object.entries(ints).forEach(([path, value]) => asInstanceOf(PluginBoxes.fieldAt(knarz, path), Int32Field).setValue(value))
    Object.entries(booleans).forEach(([path, value]) => asInstanceOf(PluginBoxes.fieldAt(knarz, path), BooleanField).setValue(value))
    source.endTransaction()
    const {engine, memory} = await loadFullEngine()
    const sync = connectSyncToEngine(engine, memory, source)
    await sync.settle(); engine.bind(); await sync.settle()
    engine.set_metronome_enabled(0)
    const half = (engine.output_len() >>> 0) >>> 1
    engine.stop(); engine.play()
    const quanta = Math.ceil(16 * STEP / half)
    const left = new Float32Array(quanta * half)
    for (let index = 0; index < quanta; index++) {
        engine.render()
        left.set(new Float32Array(memory.buffer, engine.output_ptr(), half), index * half)
    }
    sync.close()
    return left
}

const energies = (samples: Float32Array): ReadonlyArray<number> => Array.from({length: 16}, (_, step) =>
    Math.sqrt(samples.subarray(step * STEP, (step + 1) * STEP).reduce((sum, value) => sum + value * value, 0) / STEP))

describe("Knarz", () => {
    it("plays its steps", async () => {
        const levels = energies(await render({"patterns.0.steps.0": note(24), "patterns.0.steps.8": note(24)}))
        expect(levels[0]).toBeGreaterThan(0.03)
        expect(levels[8]).toBeGreaterThan(0.03)
        expect(levels[7]).toBeLessThan(levels[0] * 0.2)
    })
    it("plays a sequence for each oscillator only when they are not grouped", async () => {
        const steps = {"patterns.0.steps.0": note(24), "patterns.0.steps.24": note(24)}
        expect(energies(await render({...steps, group: 0}))[8]).toBeGreaterThan(0.01)
        expect(energies(await render({...steps, group: 2}))[8]).toBeLessThan(0.005)
    })
    it("mutes an oscillator and holds a slide", async () => {
        const muted = energies(await render({"patterns.0.steps.0": note(24)}, {mute1: true, mute2: true, mute3: true}))
        expect(Math.max(...muted)).toBeLessThan(0.0001)
        const slid = {"patterns.0.steps.0": note(24) | SLIDE, "patterns.0.steps.1": note(31)}
        const held = energies(await render(slid, {sustain: true}))
        const cut = energies(await render({...slid, "patterns.0.steps.0": note(24)}, {sustain: true}))
        expect(held[0]).toBeGreaterThan(cut[0] * 1.05)
    })
})
