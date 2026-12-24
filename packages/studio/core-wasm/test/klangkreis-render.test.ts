// Klangkreis in the FULL engine: strikes, accents and rubbing, by steps and by hand, reach the sound.
import {describe, expect, it} from "vitest"
import {asInstanceOf, int, isDefined, UUID} from "@opendaw/lib-std"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {PluginBoxes, PluginDevices, ProjectSkeleton} from "@opendaw/studio-adapters"
import {Float32Field, Int32Field} from "@opendaw/lib-box"
import {FieldKind} from "../src/engine-exports"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"

const STEP = 6000 // 48k, 120 bpm
const HELD = 90 // the stick on the first bowl

type Setup = { ints?: Readonly<Record<string, int>>, floats?: Readonly<Record<string, number>>, held?: number, steps?: int }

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
    const klangkreis = PluginDevices.createInstrument(source, "KlangkreisDeviceBox", UUID.generate(), box => box.host.refer(unit.input))
    Object.entries({decay: 0, reverb: 0, human: 0, ...floats}).forEach(([path, value]) => asInstanceOf(PluginBoxes.fieldAt(klangkreis, path), Float32Field).setValue(value))
    Object.entries(ints ?? {}).forEach(([path, value]) => asInstanceOf(PluginBoxes.fieldAt(klangkreis, path), Int32Field).setValue(value))
    source.endTransaction()
    const {engine, memory} = await loadFullEngine()
    const sync = connectSyncToEngine(engine, memory, source)
    await sync.settle(); engine.bind(); await sync.settle()
    engine.set_metronome_enabled(0)
    if (isDefined(held)) {
        const pointer = engine.input_reserve(16)
        new Uint8Array(memory.buffer, pointer, 16).set(klangkreis.address.uuid)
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
const quiet = {beating: 0}

describe("Klangkreis", () => {
    it("plays its steps, accents louder", async () => {
        const levels = peaks(await render({floats: quiet, ints: {pace: 0, "patterns.0.steps.0": 1 << 4, "patterns.0.steps.8": 1 << 4 | 1 << 12}}))
        expect(levels[0]).toBeGreaterThan(0.03)
        expect(levels[8]).toBeGreaterThan(levels[0] * 1.2)
        expect(levels[7]).toBeLessThan(levels[0] * 0.8)
    })
    it("swells while steps rub and fades after them", async () => {
        const rub = 1 << 16 << 5
        const levels = peaks(await render({
            floats: quiet, steps: 24, ints: Object.fromEntries([["pace", 0], ...Array.from({length: 12}, (_, step) => [`patterns.0.steps.${step}`, rub])])
        }))
        expect(levels[3]).toBeGreaterThan(levels[0] * 1.5)
        expect(levels[11]).toBeGreaterThan(levels[3] * 1.5)
        expect(levels[15]).toBeLessThan(levels[11])
    })
    it("sings while the editor rubs, without a step", async () => {
        const levels = peaks(await render({floats: quiet, held: 0.8, steps: 24}))
        expect(levels[20]).toBeGreaterThan(0.05)
        expect(levels[20]).toBeGreaterThan(levels[1] * 3)
    })
})
