// A plugin whose box type exists only as a schema (plans/opendaw-plugins.md, step 3): the schema is registered in the
// TS graph and in the engine, the engine meets the box, asks for the test gain module, links it late, and the gain
// box's field reaches the dsp: -6 dB renders exactly that much below 0 dB.
import * as path from "node:path"
import {readFileSync} from "node:fs"
import {describe, expect, it} from "vitest"
import {asInstanceOf, Nullable, UUID} from "@opendaw/lib-std"
import {BoxGraph, BoxSchema, Float32Field, Int32Field, PointerField, PointerTypes, SchemaBox, SchemaRegistry} from "@opendaw/lib-box"
import {BoxIO} from "@opendaw/studio-boxes"
import {buildEffectProject, peakOf} from "./helpers/effect-harness"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"
import {drainDeviceRequests, settleResources} from "../src/boot"
import {registerBoxSchema} from "../src/device-linker"
import {DeviceFactory} from "../../forge-boxes/src/schema/std/DeviceFactory"
import {ParameterPointerRules} from "../../forge-boxes/src/schema/std/Defaults"

const TEST_GAIN_MODULE = path.resolve(__dirname, "../../../../crates/target/wasm32-unknown-unknown/release/test_gain.wasm")
const QUANTA = 32

const TestGain: BoxSchema<PointerTypes> = DeviceFactory.createAudioEffect("TestGainDeviceBox", {
    10: {
        type: "float32", name: "gain", pointerRules: ParameterPointerRules,
        value: 0.0, constraints: {min: -24.0, max: 24.0, scaling: "linear"}, unit: "dB"
    }
})

const gainProject = (gain: number): BoxGraph => buildEffectProject(0.3, (source, unit) => {
    // a runtime box name is no key of the generated type map
    const box = asInstanceOf(BoxIO.create("TestGainDeviceBox" as keyof BoxIO.TypeMap, source, UUID.generate()), SchemaBox)
    asInstanceOf(box.field("host").unwrap("host"), PointerField).refer(unit.audioEffects)
    asInstanceOf(box.field("index").unwrap("index"), Int32Field).setValue(0)
    asInstanceOf(box.field("gain").unwrap("gain"), Float32Field).setValue(gain)
    return box
})

const render = async (gain: number): Promise<{ out: Float32Array, requested: ReadonlyArray<string> }> => {
    SchemaRegistry.register(TestGain)
    const {engine, memory, link} = await loadFullEngine()
    registerBoxSchema(engine, memory, TestGain)
    const sync = connectSyncToEngine(engine, memory, gainProject(gain))
    await sync.settle(); engine.bind(); await sync.settle()
    const requested: Array<string> = []
    const pending: Set<Promise<unknown>> = new Set()
    const errors: Array<unknown> = []
    const fetchDevice = async (boxType: string): Promise<Nullable<ArrayBuffer>> => {
        requested.push(boxType)
        if (boxType !== "TestGainDeviceBox") {return null}
        const bytes = readFileSync(TEST_GAIN_MODULE)
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
    }
    const drain = (): void => drainDeviceRequests(engine, memory, fetchDevice, link, pending, error => errors.push(error), drain, () => {})
    drain()
    await settleResources(pending)
    expect(errors).toEqual([])
    engine.set_metronome_enabled(0)
    const len = engine.output_len() >>> 0
    engine.stop(); engine.play()
    const out = new Float32Array(QUANTA * len)
    for (let quantum = 0; quantum < QUANTA; quantum++) {
        engine.render()
        out.set(new Float32Array(memory.buffer, engine.output_ptr(), len), quantum * len)
    }
    return {out, requested}
}

describe("a plugin box from a schema", () => {
    it("is linked on demand and its field reaches the dsp", async () => {
        const unity = await render(0.0)
        const reduced = await render(-6.0)
        expect(unity.requested).toEqual(["TestGainDeviceBox"])
        expect(peakOf(unity.out)).toBeGreaterThan(0.25)
        const factor = Math.pow(10.0, -6.0 / 20.0)
        const deviation = unity.out.reduce((max, sample, index) => Math.max(max, Math.abs(reduced.out[index] - sample * factor)), 0.0)
        expect(deviation).toBeLessThan(1.0e-5)
    }, 30000)
})
