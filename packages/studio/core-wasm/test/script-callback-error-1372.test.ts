// Live errors 1372-1373: an Apparat script with a typo in noteOn ("truea is not defined"). The bridge called
// noteOn, noteOff, paramChanged and reset outside the guard that `process` has, so the error was thrown through
// the engine and failed it. Now every user callback silences the device with one message, like `process` does.
import {describe, expect, it} from "vitest"
import {UUID} from "@opendaw/lib-std"
import {
    ApparatDeviceBox, AudioUnitBox, NoteEventBox, NoteEventCollectionBox, NoteRegionBox, TrackBox,
    WerkstattDeviceBox, WerkstattParameterBox
} from "@opendaw/studio-boxes"
import {PluginDevices, ProjectSkeleton, ScriptCompiler, TrackType} from "@opendaw/studio-adapters"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"

const APPARAT = {headerTag: "apparat", registryName: "apparatProcessors", functionName: "apparat"}
const WERKSTATT = {headerTag: "werkstatt", registryName: "werkstattProcessors", functionName: "werkstatt"}

const instrument = (noteOn: string, noteOff: string) => `class Processor {
    held = 0
    noteOn(pitch, velocity, cent, id) { ${noteOn}; this.held++ }
    noteOff(id) { ${noteOff}; this.held-- }
    process(output, {s0, s1}) { for (let i = s0; i < s1; i++) { output[0][i] = 0.25; output[1][i] = 0.25 } }
}`

const renderInstrument = async (code: string) => {
    const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    source.beginTransaction()
    const unit = AudioUnitBox.create(source, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
        box.index.setValue(1)
    })
    const device = ApparatDeviceBox.create(source, UUID.generate(), box => {
        box.host.refer(unit.input)
        box.code.setValue("// @apparat js 1 1\n" + code)
    })
    const track = TrackBox.create(source, UUID.generate(), box => {
        box.type.setValue(TrackType.Notes)
        box.enabled.setValue(true)
        box.index.setValue(0)
        box.target.refer(unit)
        box.tracks.refer(unit.tracks)
    })
    const events = NoteEventCollectionBox.create(source, UUID.generate())
    NoteEventBox.create(source, UUID.generate(), box => {
        box.events.refer(events.events)
        box.position.setValue(0)
        box.duration.setValue(240)
        box.pitch.setValue(60)
        box.velocity.setValue(0.8)
    })
    NoteRegionBox.create(source, UUID.generate(), box => {
        box.regions.refer(track.regions)
        box.events.refer(events.owners)
        box.position.setValue(0)
        box.duration.setValue(10_000)
        box.loopDuration.setValue(10_000)
    })
    source.endTransaction()
    new Function(ScriptCompiler.wrap(APPARAT, UUID.toString(device.address.uuid), 1, code))()
    const messages: Array<string> = []
    const {engine, memory} = await loadFullEngine(48000, (_uuid, message) => messages.push(message))
    const sync = connectSyncToEngine(engine, memory, source)
    await sync.settle(); engine.bind(); await sync.settle()
    engine.set_metronome_enabled(0)
    engine.stop(); engine.play()
    const len = engine.output_len() >>> 0
    const quanta: Array<Float32Array> = []
    for (let quantum = 0; quantum < 100; quantum++) {
        engine.render()
        quanta.push(new Float32Array(memory.buffer, engine.output_ptr(), len).slice())
    }
    return {quanta, messages}
}

describe("a script that throws outside process (live errors 1372-1373)", () => {
    it("noteOn: the device is silenced with one message, the engine keeps rendering", async () => {
        const {quanta, messages} = await renderInstrument(instrument("const flag = truea", ""))
        expect(messages).toEqual(["Runtime error: ReferenceError: truea is not defined"])
        expect(quanta.every(quantum => quantum.every(sample => sample === 0))).toBe(true)
    }, 30000)
    it("noteOff: the device plays until the error, then is silent", async () => {
        const {quanta, messages} = await renderInstrument(instrument("", "const flag = truea"))
        expect(messages).toEqual(["Runtime error: ReferenceError: truea is not defined"])
        expect(quanta[0].some(sample => sample !== 0)).toBe(true)
        expect(quanta.at(-1)?.every(sample => sample === 0)).toBe(true)
    }, 30000)
    it("paramChanged: a live parameter change silences the device with one message", async () => {
        const code = `// @param amount 0.5
class Processor {
    loaded = false
    paramChanged(label, value) { if (this.loaded) { const flag = truea } this.loaded = true }
    process({src, out}, {s0, s1}) { for (let i = s0; i < s1; i++) { out[0][i] = 0.25; out[1][i] = 0.25 } }
}`
        const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
            ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        source.beginTransaction()
        const unit = AudioUnitBox.create(source, UUID.generate(), box => {
            box.collection.refer(rootBox.audioUnits)
            box.output.refer(primaryAudioBusBox.input)
            box.index.setValue(1)
        })
        PluginDevices.createInstrument(source, "VaporisateurDeviceBox", UUID.generate(), box => box.host.refer(unit.input))
        const device = WerkstattDeviceBox.create(source, UUID.generate(), box => {
            box.host.refer(unit.audioEffects)
            box.index.setValue(0)
            box.code.setValue("// @werkstatt js 1 1\n" + code)
        })
        const parameter = WerkstattParameterBox.create(source, UUID.generate(), box => {
            box.owner.refer(device.parameters)
            box.label.setValue("amount")
            box.index.setValue(0)
            box.value.setValue(0.5)
            box.defaultValue.setValue(0.5)
        })
        source.endTransaction()
        new Function(ScriptCompiler.wrap(WERKSTATT, UUID.toString(device.address.uuid), 1, code))()
        const messages: Array<string> = []
        const {engine, memory} = await loadFullEngine(48000, (_uuid, message) => messages.push(message))
        const sync = connectSyncToEngine(engine, memory, source)
        await sync.settle(); engine.bind(); await sync.settle()
        engine.set_metronome_enabled(0)
        engine.stop(); engine.play()
        const len = engine.output_len() >>> 0
        const render = (): Float32Array => {
            for (let quantum = 0; quantum < 4; quantum++) {engine.render()}
            return new Float32Array(memory.buffer, engine.output_ptr(), len).slice()
        }
        expect(render().some(sample => sample !== 0)).toBe(true)
        expect(messages).toEqual([])
        source.beginTransaction()
        parameter.value.setValue(0.8)
        source.endTransaction()
        await sync.settle()
        expect(render().every(sample => sample === 0)).toBe(true)
        expect(messages).toEqual(["Runtime error: ReferenceError: truea is not defined"])
    }, 30000)
})
