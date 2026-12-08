// A project whose plugin is missing (plans/opendaw-plugins.md, step 4): the plugin's box loads as a placeholder with
// the fields every device shares, the engine registers only those, takes the project without a checksum mismatch,
// finds no module, skips the device and renders the dry signal. An automation track keeps its target in the box.
import {describe, expect, it} from "vitest"
import {asInstanceOf, Nullable, Option, UUID} from "@opendaw/lib-std"
import {BoxGraph, BoxSchema, Float32Field, Int32Field, PlaceholderBox, PointerField, PointerTypes, SchemaBox, SchemaRegistry} from "@opendaw/lib-box"
import {BoxIO, TrackBox} from "@opendaw/studio-boxes"
import {TrackType} from "@opendaw/studio-adapters"
import {buildEffectProject, peakOf} from "./helpers/effect-harness"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"
import {drainDeviceRequests, settleResources} from "../src/boot"
import {registerBoxSchema} from "../src/device-linker"
import {DeviceFactory} from "../../forge-boxes/src/schema/std/DeviceFactory"
import {ParameterPointerRules} from "../../forge-boxes/src/schema/std/Defaults"

const QUANTA = 32

const TestGain: BoxSchema<PointerTypes> = DeviceFactory.createAudioEffect("TestGainDeviceBox", {
    10: {
        type: "float32", name: "gain", pointerRules: ParameterPointerRules,
        value: 0.0, constraints: {min: -24.0, max: 24.0, scaling: "linear"}, unit: "dB"
    }
})
const TestGainDevice: BoxSchema<PointerTypes> = DeviceFactory.createAudioEffect("TestGainDeviceBox", {})

const project = (withEffect: boolean): BoxGraph => buildEffectProject(0.3, (source, unit) => {
    if (!withEffect) {return unit}
    const box = SchemaBox.create(source, UUID.generate(), TestGain)
    asInstanceOf(box.field("host").unwrap("host"), PointerField).refer(unit.audioEffects)
    asInstanceOf(box.field("index").unwrap("index"), Int32Field).setValue(0)
    asInstanceOf(box.field("gain").unwrap("gain"), Float32Field).setValue(-12.0)
    TrackBox.create(source, UUID.generate(), track => {
        track.type.setValue(TrackType.Value)
        track.index.setValue(1)
        track.target.refer(asInstanceOf(box.field("gain").unwrap("gain"), Float32Field))
        track.tracks.refer(unit.tracks)
    })
    return box
})

const render = async (graph: BoxGraph): Promise<{ out: Float32Array, requested: ReadonlyArray<string> }> => {
    const {engine, memory, link} = await loadFullEngine()
    registerBoxSchema(engine, memory, TestGainDevice)
    const sync = connectSyncToEngine(engine, memory, graph)
    await sync.settle(); engine.bind(); await sync.settle()
    const requested: Array<string> = []
    const pending: Set<Promise<unknown>> = new Set()
    const errors: Array<unknown> = []
    const fetchDevice = async (boxType: string): Promise<Nullable<WebAssembly.Module>> => {
        requested.push(boxType)
        return null
    }
    const drain = (): void => drainDeviceRequests(engine, memory, fetchDevice, link, pending, error => errors.push(error), drain, () => {})
    drain()
    await settleResources(pending)
    await sync.settle()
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

describe("a missing plugin", () => {
    it("loads as a placeholder, the engine skips it and plays the rest", async () => {
        SchemaRegistry.registerPlaceholder({schema: TestGainDevice, fieldRules: ParameterPointerRules})
        const saved = project(true).toArrayBuffer()
        const loaded = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        loaded.fromArrayBuffer(saved)
        const placeholder = asInstanceOf(loaded.boxes().find(box => box.name === "TestGainDeviceBox"), PlaceholderBox)
        const track = loaded.boxes().find(box => box instanceof TrackBox && box.target.targetAddress.mapOr(address =>
            UUID.equals(address.uuid, placeholder.address.uuid), false))
        expect(track).toBeDefined()
        expect(loaded.unresolvablePointers()).toEqual([])
        const missing = await render(loaded)
        const dry = await render(project(false))
        expect(missing.requested).toEqual(["TestGainDeviceBox"])
        expect(peakOf(missing.out)).toBeGreaterThan(0.25)
        expect(Array.from(missing.out)).toEqual(Array.from(dry.out))
    }, 30000)
})

describe("a plugin installed after its placeholder", () => {
    it("replaces the placeholder's fields in the engine, another schema is still refused", async () => {
        const {engine, memory} = await loadFullEngine()
        registerBoxSchema(engine, memory, TestGainDevice, true)
        expect(() => registerBoxSchema(engine, memory, TestGain)).not.toThrow()
        expect(() => registerBoxSchema(engine, memory, TestGainDevice)).toThrow(/known with other fields/)
        expect(() => registerBoxSchema(engine, memory, TestGainDevice, true)).not.toThrow()
        const sync = connectSyncToEngine(engine, memory, project(true))
        await sync.settle()
    }, 30000)
})
