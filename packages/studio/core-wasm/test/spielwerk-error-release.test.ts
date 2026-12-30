// A Spielwerk script that stops running (an error, a new script) must end the notes it started and the ones it
// forwarded. The instrument counts its held voices, so a missing note-off shows as a level that never falls.
import {describe, expect, it} from "vitest"
import {Nullable, UUID} from "@opendaw/lib-std"
import {ApparatDeviceBox, AudioUnitBox, SpielwerkDeviceBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton, ScriptCompiler} from "@opendaw/studio-adapters"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"

const INSTRUMENT = `class Processor {
    voices = new Set()
    noteOn(pitch, velocity, cent, id) { this.voices.add(id) }
    noteOff(id) { this.voices.delete(id) }
    process(output, block) {
        const [l, r] = output
        const level = this.voices.size / 100
        for (let i = block.s0; i < block.s1; i++) { l[i] += level; r[i] += level }
    }
}`

// three notes on the first call, sounding for the given pulses, then `then` runs on every later call
const chord = (duration: number, then: string = "") => `class Processor {
    calls = 0;
    * process(block, events) {
        if (this.calls++ === 0) {
            for (const pitch of [60, 64, 67]) {yield {position: block.from, duration: ${duration}, pitch, velocity: 0.8, cent: 0}}
            return
        }
        ${then}
    }
    message() {throw new Error("message")}
}`
const LONG = 1_000_000
const IDLE = "class Processor { * process(block, events) {} }"
const BROKEN = "class Processor { constructor() {throw new Error('constructor')} * process(block, events) {} }"
const NO_PASS = "// @no-pass\n"

type Swap = Readonly<{quantum: number, code: string}>
type Scene = Readonly<{scripts: ReadonlyArray<string>, swap?: Swap, messageAt?: number}>

const SWAP_AT = 100

// renders the chain of scripts and returns the held voices per quantum, `swap` recompiles the LAST script
const run = async ({scripts, swap, messageAt}: Scene) => {
    const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    const compile = (uuid: UUID.Bytes, version: number, code: string) =>
        new Function(ScriptCompiler.wrap({
            headerTag: "spielwerk", registryName: "spielwerkProcessors", functionName: "spielwerk"
        }, UUID.toString(uuid), version, code))()
    source.beginTransaction()
    const unit = AudioUnitBox.create(source, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
        box.index.setValue(1)
    })
    const apparat = ApparatDeviceBox.create(source, UUID.generate(), box => {
        box.host.refer(unit.input)
        box.code.setValue("// @apparat js 1 1\n" + INSTRUMENT)
    })
    const devices = scripts.map((code, index) => SpielwerkDeviceBox.create(source, UUID.generate(), box => {
        box.host.refer(unit.midiEffects)
        box.index.setValue(index)
        box.code.setValue("// @spielwerk js 1 1\n" + code)
    }))
    source.endTransaction()
    new Function(ScriptCompiler.wrap({headerTag: "apparat", registryName: "apparatProcessors", functionName: "apparat"},
        UUID.toString(apparat.address.uuid), 1, INSTRUMENT))()
    devices.forEach((device, index) => compile(device.address.uuid, 1, scripts[index]))
    const last = devices[devices.length - 1].address.uuid
    const messages: Array<string> = []
    const {engine, memory, scriptBridges} = await loadFullEngine(48000, (_uuid, message) => messages.push(message))
    const sync = connectSyncToEngine(engine, memory, source)
    await sync.settle(); engine.bind(); await sync.settle()
    engine.set_metronome_enabled(0)
    engine.stop(); engine.play()
    const half = (engine.output_len() >>> 0) >>> 1
    const counts: Array<number> = []
    for (let quantum = 0; quantum < 300; quantum++) {
        if (swap?.quantum === quantum) {compile(last, 2, swap.code)}
        if (messageAt === quantum) {scriptBridges.message(UUID.toString(last), "boom")}
        engine.render()
        counts.push(Math.round(new Float32Array(memory.buffer, engine.output_ptr(), half)[half - 1] * 100))
    }
    sync.close()
    return {counts, messages}
}

const expectReleased = ({counts, messages}: Awaited<ReturnType<typeof run>>, error: Nullable<string>) => {
    expect(Math.max(...counts), "the notes sounded first").toBe(3)
    expect(counts.slice(SWAP_AT + 20).filter(count => count > 0).length, "quanta still sounding").toBe(0)
    if (error === null) {expect(messages).toEqual([])} else {expect(messages[0]).toContain(error)}
}

describe("Spielwerk ends its notes when its script stops running", () => {
    for (const routing of ["", NO_PASS]) {
        const name = routing === "" ? "pass" : "no-pass"
        it(`an error in process (${name})`, async () => {
            expectReleased(await run({scripts: [routing + chord(LONG, `if (this.calls > ${SWAP_AT}) throw new Error("late")`)]}), "late")
        }, 60000)
        it(`an error in the very range a note ends (${name})`, async () => {
            expectReleased(await run({scripts: [routing + chord(100, `if (block.to > 100) throw new Error("end")`)]}), "end")
        }, 60000)
        it(`an invalid note (${name})`, async () => {
            expectReleased(await run({scripts: [routing + chord(LONG,
                `if (this.calls > ${SWAP_AT}) yield {position: block.from, duration: 1, pitch: 200, velocity: 1}`)]}), "Pitch out of range")
        }, 60000)
        it(`an error in message (${name})`, async () => {
            expectReleased(await run({scripts: [routing + chord(LONG)], messageAt: SWAP_AT}), "message")
        }, 60000)
        it(`a new script (${name})`, async () => {
            expectReleased(await run({scripts: [routing + chord(LONG)], swap: {quantum: SWAP_AT, code: routing + IDLE}}), null)
        }, 60000)
        it(`a new script that fails in its constructor (${name})`, async () => {
            expectReleased(await run({scripts: [routing + chord(LONG)], swap: {quantum: SWAP_AT, code: routing + BROKEN}}), "constructor")
        }, 60000)
    }
    it("forwarded notes end when the new script keeps its input", async () => {
        expectReleased(await run({scripts: [chord(LONG), IDLE], swap: {quantum: SWAP_AT, code: NO_PASS + IDLE}}), null)
    }, 60000)
    it("forwarded notes sound on when the new script passes its input", async () => {
        const {counts} = await run({scripts: [chord(LONG), IDLE], swap: {quantum: SWAP_AT, code: IDLE}})
        expect(counts[counts.length - 1]).toBe(3)
    }, 60000)
    it("forwarded notes sound on through an error and end with their source", async () => {
        const failing = `class Processor { calls = 0; * process() { if (++this.calls > 20) throw new Error("late") } }`
        const {counts, messages} = await run({scripts: [chord(400), failing]})
        expect(messages[0]).toContain("late")
        expect(counts[60]).toBe(3)
        expect(counts[counts.length - 1]).toBe(0)
    }, 60000)
})
