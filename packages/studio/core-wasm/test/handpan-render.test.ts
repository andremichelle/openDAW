// Handpan in the FULL engine: silent until its hands are asked to play.
import {describe, expect, it} from "vitest"
import {asInstanceOf, int, isDefined, UUID} from "@opendaw/lib-std"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {PluginBoxes, PluginDevices, ProjectSkeleton} from "@opendaw/studio-adapters"
import {BooleanField, Float32Field} from "@opendaw/lib-box"
import {FieldKind} from "../src/engine-exports"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"

const STEP = 6000 // 48k, 120 bpm
const HELD = 90 // the hand that wakes it

type Setup = { floats?: Readonly<Record<string, number>>, held?: number, drone?: boolean, steps?: int }

const render = async ({floats, held, drone, steps = 16}: Setup): Promise<Float32Array> => {
    const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox, timelineBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    source.beginTransaction()
    timelineBox.loopArea.enabled.setValue(false)
    const unit = AudioUnitBox.create(source, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
        box.index.setValue(1)
    })
    const handpan = PluginDevices.createInstrument(source, "HandpanDeviceBox", UUID.generate(), box => box.host.refer(unit.input))
    Object.entries({reverb: 0, ...floats}).forEach(([path, value]) => asInstanceOf(PluginBoxes.fieldAt(handpan, path), Float32Field).setValue(value))
    if (drone === true) {asInstanceOf(PluginBoxes.fieldAt(handpan, "drone"), BooleanField).setValue(true)}
    source.endTransaction()
    const {engine, memory} = await loadFullEngine()
    const sync = connectSyncToEngine(engine, memory, source)
    await sync.settle(); engine.bind(); await sync.settle()
    engine.set_metronome_enabled(0)
    if (isDefined(held)) {
        const pointer = engine.input_reserve(16)
        new Uint8Array(memory.buffer, pointer, 16).set(handpan.address.uuid)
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

describe("Handpan", () => {
    it("is silent until something touches it", async () => {
        expect(Math.max(...peaks(await render({floats: {}})))).toBe(0)
    })
    it("plays by itself once a hand wakes it", async () => {
        const levels = peaks(await render({floats: {pace: 1}, drone: true, held: 1}))
        expect(Math.max(...levels)).toBeGreaterThan(0.05)
        expect(Math.max(...levels)).toBeLessThan(1)
    })
})
