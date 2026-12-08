import {describe, expect, it} from "vitest"
import {asDefined, asInstanceOf, UUID} from "@opendaw/lib-std"
import {ProjectSkeleton, PluginDevices} from "@opendaw/studio-adapters"
import {buildEffectProject, peakOf, renderEffect, renderEffectToggling} from "./helpers/effect-harness"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"
import {EffectDeviceSchemaBox, DeviceFields, BooleanField, Float32Field, Int32Field} from "@opendaw/lib-box"

describe("Tuner", () => {
    it("saves calibration and display settings with the project", () => {
        const source = buildEffectProject(0.5, (graph, unit) => PluginDevices.createEffect(graph, "TunerDeviceBox", UUID.generate(), box => {
            box.host.refer(unit.audioEffects)
            DeviceFields.typed(box, "reference", Float32Field).setValue(432)
            DeviceFields.typed(box, "view", Int32Field).setValue(1)
            DeviceFields.typed(box, "strobe", BooleanField).setValue(true)
            DeviceFields.typed(box, "showFrequency", BooleanField).setValue(true)
            DeviceFields.typed(box, "autoFollow", BooleanField).setValue(false)
            DeviceFields.typed(box, "historyCenter", Float32Field).setValue(57)
            DeviceFields.typed(box, "historySpan", Float32Field).setValue(12)
        }))
        const restored = asInstanceOf(asDefined(ProjectSkeleton.decode(ProjectSkeleton.encode(source)).boxGraph.boxes()
            .find(box => (box instanceof EffectDeviceSchemaBox && box.name === "TunerDeviceBox"))), EffectDeviceSchemaBox)
        expect([DeviceFields.typed(restored, "reference", Float32Field).getValue(), DeviceFields.typed(restored, "view", Int32Field).getValue(), DeviceFields.typed(restored, "strobe", BooleanField).getValue(), DeviceFields.typed(restored, "showFrequency", BooleanField).getValue(),
            DeviceFields.typed(restored, "autoFollow", BooleanField).getValue(), DeviceFields.typed(restored, "historyCenter", Float32Field).getValue(), DeviceFields.typed(restored, "historySpan", Float32Field).getValue()])
            .toEqual([432, 1, true, true, false, 57, 12])
    })

    it("passes audio unchanged, including when bypass changes during playback", async () => {
        const baseline = await renderEffect(buildEffectProject(0.5, (_source, unit) => unit), 120)
        const source = buildEffectProject(0.5, (graph, unit) => PluginDevices.createEffect(graph, "TunerDeviceBox", UUID.generate(), box => {
            box.host.refer(unit.audioEffects)
            box.index.setValue(0)
            DeviceFields.typed(box, "reference", Float32Field).setValue(410)
        }))
        const tuner = asInstanceOf(asDefined(source.boxes().find(box => (box instanceof EffectDeviceSchemaBox && box.name === "TunerDeviceBox"))), EffectDeviceSchemaBox)
        const measured = await renderEffectToggling(source, () => tuner.enabled.setValue(false), {quanta: 120, toggleAt: 80})
        expect(peakOf(baseline)).toBeGreaterThan(0.01)
        expect(measured).toEqual(baseline)
    }, 120000)

    it("registers and broadcasts the detected frequency, confidence and level", async () => {
        const source = buildEffectProject(0.05, (graph, unit) => PluginDevices.createEffect(graph, "TunerDeviceBox", UUID.generate(), box => {
            box.host.refer(unit.audioEffects)
            box.index.setValue(0)
        }))
        const tuner = asInstanceOf(asDefined(source.boxes().find(box => (box instanceof EffectDeviceSchemaBox && box.name === "TunerDeviceBox"))), EffectDeviceSchemaBox)
        const {engine, memory} = await loadFullEngine()
        const sync = connectSyncToEngine(engine, memory, source)
        await sync.settle(); engine.bind(); await sync.settle()
        let dataPtr = 0
        for (let index = 0; index < engine.broadcast_count(); index++) {
            const ptr = engine.input_reserve(48)
            if (engine.broadcast_entry(index, ptr) === 0) {continue}
            const record = new DataView(memory.buffer, ptr, 48)
            const uuid = new Uint8Array(memory.buffer, ptr, 16) as UUID.Bytes
            if (UUID.equals(uuid, tuner.address.uuid) && record.getUint32(28, true) === 1 && record.getUint16(32, true) === 0) {
                expect(record.getUint32(24, true)).toBe(3)
                dataPtr = record.getUint32(20, true)
                engine.broadcast_set_active(index, 1)
            }
        }
        expect(dataPtr).not.toBe(0)
        engine.set_metronome_enabled(0)
        engine.stop(); engine.play()
        for (let quantum = 0; quantum < 120; quantum++) {engine.render()}
        const [frequency, confidence, level] = new Float32Array(memory.buffer, dataPtr, 3)
        // The harness plays middle C at A4=440 Hz.
        expect(Math.abs(1200 * Math.log2(frequency / 261.625565))).toBeLessThan(3)
        expect(confidence).toBeGreaterThan(0.95)
        expect(level).toBeGreaterThan(-40)
        expect(level).toBeLessThan(-20)
        source.beginTransaction(); DeviceFields.typed(tuner, "reference", Float32Field).setValue(480); source.endTransaction()
        await sync.settle()
        for (let quantum = 0; quantum < 40; quantum++) {engine.render()}
        expect(new Float32Array(memory.buffer, dataPtr, 3)[0]).toBeCloseTo(frequency, 1)
    }, 120000)
})
