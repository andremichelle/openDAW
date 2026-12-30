// #677: with Hold on, a key played on a stopped transport keeps stepping after its release. Stop pressed while
// the transport already stands must end it, as the worklet does it: `pause` followed by `stop_faded`.
import {describe, expect, it} from "vitest"
import {BooleanField, DeviceFields, Float32Field, Int32Field} from "@opendaw/lib-box"
import {UUID} from "@opendaw/lib-std"
import {ApparatDeviceBox, AudioUnitBox} from "@opendaw/studio-boxes"
import {PluginDevices, ProjectSkeleton, ScriptCompiler} from "@opendaw/studio-adapters"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"

const DC_WHILE_HELD = `class Processor {
    voices = []
    noteOn(pitch, velocity, cent, id) { this.voices.push(id) }
    noteOff(id) { this.voices = this.voices.filter(voice => voice !== id) }
    reset() { this.voices = [] }
    process(output, block) {
        const [l] = output
        if (this.voices.length > 0) { for (let i = block.s0; i < block.s1; i++) { l[i] += 0.3 } }
    }
}`

const setup = async () => {
    const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    source.beginTransaction()
    const unit = AudioUnitBox.create(source, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
        box.index.setValue(1)
    })
    const apparat = ApparatDeviceBox.create(source, UUID.generate(), box => {
        box.host.refer(unit.input)
        box.code.setValue("// @apparat js 1 1\n" + DC_WHILE_HELD)
    })
    new Function(ScriptCompiler.wrap(
        {headerTag: "apparat", registryName: "apparatProcessors", functionName: "apparat"},
        UUID.toString(apparat.address.uuid), 1, DC_WHILE_HELD))()
    PluginDevices.createEffect(source, "ArpeggioDeviceBox", UUID.generate(), box => {
        box.host.refer(unit.midiEffects)
        DeviceFields.typed(box, "rateIndex", Int32Field).setValue(9)
        DeviceFields.typed(box, "gate", Float32Field).setValue(0.5)
        DeviceFields.typed(box, "hold", BooleanField).setValue(true)
    })
    source.endTransaction()
    const {engine, memory} = await loadFullEngine()
    const sync = connectSyncToEngine(engine, memory, source)
    await sync.settle(); engine.bind(); await sync.settle()
    engine.set_metronome_enabled(0)
    engine.stop()
    const half = engine.output_len() >>> 1
    const stage = () => new Uint8Array(memory.buffer, engine.input_reserve(16), 16).set(unit.address.uuid)
    const countSteps = (seconds: number): number => {
        const quanta = Math.ceil(seconds * 48000 / half)
        const state = {steps: 0, last: 0.0}
        for (let quantum = 0; quantum < quanta; quantum++) {
            engine.render()
            for (const value of new Float32Array(memory.buffer, engine.output_ptr(), half)) {
                if (state.last <= 1e-6 && value > 0.1) {state.steps++}
                state.last = value
            }
        }
        return state.steps
    }
    return {
        countSteps,
        press: (pitch: number) => {stage(); engine.note_signal_on(pitch, 0.8)},
        release: (pitch: number) => {stage(); engine.note_signal_off(pitch)},
        stop: () => {engine.pause(); engine.stop_faded()}
    }
}

describe("arpeggio Hold on a stopped transport", () => {
    it("Stop ends the held notes, the next key starts a new set", async () => {
        const {countSteps, press, release, stop} = await setup()
        press(60)
        countSteps(0.5)
        release(60)
        expect(countSteps(1.0), "Hold keeps stepping after the release").toBeGreaterThan(5)
        stop()
        countSteps(0.1) // the faded quantum and the last voice
        expect(countSteps(1.0), "silent after Stop").toBe(0)
        press(64)
        countSteps(0.2)
        release(64)
        expect(countSteps(1.0), "Hold works again").toBeGreaterThan(5)
    }, 60000)
})
