// Kessel's own pattern in the FULL engine: hits land on their steps, the accent is louder, an empty pattern is silent.
import {describe, expect, it} from "vitest"
import {asInstanceOf, int, UUID} from "@opendaw/lib-std"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {PluginBoxes, PluginDevices, ProjectSkeleton} from "@opendaw/studio-adapters"
import {Int32Field} from "@opendaw/lib-box"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"

const STEP = 6000 // 48k, 120 bpm
const RIM = 1 << 5
const ACCENT = 1 << 11

const render = async (steps: Readonly<Record<int, int>>, length: int): Promise<Float32Array> => {
    const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox, timelineBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    source.beginTransaction()
    timelineBox.loopArea.enabled.setValue(false)
    const unit = AudioUnitBox.create(source, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
        box.index.setValue(1)
    })
    const kessel = PluginDevices.createInstrument(source, "KesselDeviceBox", UUID.generate(), box => box.host.refer(unit.input))
    const write = (path: string, value: int) => asInstanceOf(PluginBoxes.fieldAt(kessel, path), Int32Field).setValue(value)
    write("patterns.0.length", length)
    Object.entries(steps).forEach(([step, word]) => write(`patterns.0.steps.${step}`, word))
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

const peaks = (samples: Float32Array): ReadonlyArray<number> => Array.from({length: 16}, (_, step) =>
    samples.subarray(step * STEP, (step + 1) * STEP).reduce((peak, value) => Math.max(peak, Math.abs(value)), 0))

describe("Kessel pattern", () => {
    it("plays the hits on their steps, accents louder, and repeats after its length", async () => {
        const levels = peaks(await render({0: RIM, 3: RIM | ACCENT}, 8))
        expect(levels.map(level => level > 0.01)).toEqual(Array.from({length: 16}, (_, step) => step % 8 === 0 || step % 8 === 3))
        expect(levels[3]).toBeGreaterThan(levels[0] * 1.2)
    })
    it("is silent without hits", async () => {
        expect(Math.max(...peaks(await render({}, 16)))).toBe(0)
    })
})
