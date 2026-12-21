import {describe, expect, it} from "vitest"
import {Option, UUID} from "@opendaw/lib-std"
import {
    BoxGraph,
    InstrumentDeviceSchemaBox,
    DeviceFields,
    BooleanField,
    Float32Field,
    Int32Field
} from "@opendaw/lib-box"
import {BoxIO} from "@opendaw/studio-boxes"
import {PluginDevices} from "@opendaw/studio-adapters"

describe("InstrumentDeviceSchemaBox defaults", () => {
    it("creates with expected parameter defaults", () => {
        const boxGraph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        boxGraph.beginTransaction()
        const box = PluginDevices.createInstrument(boxGraph, "NanoDeviceBox", UUID.generate())
        expect(DeviceFields.typed(box, "octave", Int32Field).getValue()).toBe(0)
        expect(DeviceFields.typed(box, "tune", Float32Field).getValue()).toBe(0)
        expect(DeviceFields.typed(box, "volume", Float32Field).getValue()).toBeCloseTo(-3.0)
        expect(DeviceFields.typed(box, "attack", Float32Field).getValue()).toBeCloseTo(0.003)
        expect(DeviceFields.typed(box, "release", Float32Field).getValue()).toBeCloseTo(0.1)
        expect(DeviceFields.typed(box, "sampleStart", Float32Field).getValue()).toBeCloseTo(0.0)
        expect(DeviceFields.typed(box, "sampleEnd", Float32Field).getValue()).toBeCloseTo(1.0)
        expect(box.enabled.getValue()).toBe(true)
        expect(DeviceFields.typed(box, "rootKey", Int32Field).getValue()).toBe(60)
        expect(DeviceFields.typed(box, "loop", BooleanField).getValue()).toBe(false)
        expect(DeviceFields.typed(box, "loopFade", Float32Field).getValue()).toBeCloseTo(0.05)
        expect(DeviceFields.typed(box, "loopStart", Float32Field).getValue()).toBeCloseTo(0.0)
        expect(DeviceFields.typed(box, "loopEnd", Float32Field).getValue()).toBeCloseTo(1.0)
    })
})
