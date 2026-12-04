import {describe, expect, it} from "vitest"
import {Option, UUID} from "@opendaw/lib-std"
import {BoxGraph, EffectDeviceSchemaBox, DeviceFields, Float32Field, InstrumentDeviceSchemaBox} from "@opendaw/lib-box"
import {AudioUnitBox, BoxIO} from "@opendaw/studio-boxes"
import {InstrumentFactories, ProjectSkeleton, PluginDevices} from "@opendaw/studio-adapters"
import {AudioUnitType, IconSymbol} from "@opendaw/studio-enums"
import {RevampBands} from "./RevampBands"

// live error 1206: a loaded box had initValue 0, so "Reset Value" set the Revamp high-pass Q to 0 (NaN output)
describe("Reset Value on a loaded box restores the factory default", () => {
    const reload = (source: BoxGraph<BoxIO.TypeMap>): BoxGraph<BoxIO.TypeMap> => {
        const loaded = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        loaded.fromArrayBuffer(source.toArrayBuffer(), false)
        return loaded
    }
    const create = () => {
        const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
        const {boxGraph, mandatoryBoxes: {rootBox, primaryAudioBusBox, primaryAudioUnitBox}} = skeleton
        boxGraph.beginTransaction()
        const revamp = PluginDevices.createStockEffect(boxGraph, RevampBands.BoxType, primaryAudioUnitBox.audioEffects, 0, "Revamp", {})
        const reverb = PluginDevices.createEffect(boxGraph, "ReverbDeviceBox", UUID.generate(), box => {
            DeviceFields.typed(box, "preDelay", Float32Field).setInitValue(0.001)
            box.host.refer(primaryAudioUnitBox.audioEffects)
        })
        const instrumentUnit = AudioUnitBox.create(boxGraph, UUID.generate(), box => {
            box.collection.refer(rootBox.audioUnits)
            box.output.refer(primaryAudioBusBox.input)
            box.type.setValue(AudioUnitType.Instrument)
            box.index.setValue(1)
        })
        const vaporisateur = InstrumentFactories.Vaporisateur.create(
            boxGraph, instrumentUnit.input, "Vaporisateur", IconSymbol.Piano)
        boxGraph.endTransaction()
        return {boxGraph, revamp, reverb, vaporisateur}
    }
    it("Revamp Q, order and gain", () => {
        const {boxGraph, revamp: {address: {uuid}}} = create()
        const loaded = reload(boxGraph)
        const box = loaded.findBox<EffectDeviceSchemaBox>(uuid).unwrap()
        const bands = RevampBands.of(box)
        loaded.beginTransaction()
        bands.highPass.q.setValue(4.0)
        bands.lowPass.q.setValue(4.0)
        bands.midBell.q.setValue(4.0)
        bands.highPass.order.setValue(3)
        bands.highShelf.gain.setValue(-12.0)
        bands.midBell.gain.setValue(-12.0)
        ;[bands.highPass.q, bands.lowPass.q, bands.midBell.q, bands.highPass.order, bands.highShelf.gain, bands.midBell.gain]
            .forEach(field => field.reset())
        loaded.endTransaction()
        expect(bands.highPass.q.getValue()).toBeCloseTo(Math.SQRT1_2, 6)
        expect(bands.lowPass.q.getValue()).toBeCloseTo(Math.SQRT1_2, 6)
        expect(bands.midBell.q.getValue()).toBeCloseTo(Math.SQRT1_2, 6)
        expect(bands.highPass.order.getValue()).toBe(1)
        expect(bands.highShelf.gain.getValue()).toBe(6.0)
        expect(bands.midBell.gain.getValue()).toBe(6.0)
    })
    it("Reverb pre-delay", () => {
        const {boxGraph, reverb: {address: {uuid}}} = create()
        const loaded = reload(boxGraph)
        const box = loaded.findBox<EffectDeviceSchemaBox>(uuid).unwrap()
        expect(DeviceFields.typed(box, "preDelay", Float32Field).initValue).toBeCloseTo(0.001, 6)
    })
    it("Vaporisateur filter and envelope", () => {
        const {boxGraph, vaporisateur: {address: {uuid}}} = create()
        const loaded = reload(boxGraph)
        const box = loaded.findBox<InstrumentDeviceSchemaBox>(uuid).unwrap()
        expect(DeviceFields.typed(box, "cutoff", Float32Field).initValue).toBe(8000.0)
        expect(DeviceFields.typed(box, "resonance", Float32Field).initValue).toBeCloseTo(0.1, 6)
        expect(DeviceFields.typed(box, "attack", Float32Field).initValue).toBeCloseTo(0.005, 6)
        expect(DeviceFields.typed(box, "release", Float32Field).initValue).toBe(0.5)
    })
    it("stored values still win over the schema defaults", () => {
        const {boxGraph, revamp} = create()
        boxGraph.beginTransaction()
        RevampBands.of(revamp).highPass.q.setValue(2.5)
        boxGraph.endTransaction()
        const box = reload(boxGraph).findBox<EffectDeviceSchemaBox>(revamp.address.uuid).unwrap()
        const bands = RevampBands.of(box)
        expect(bands.highPass.q.getValue()).toBe(2.5)
    })
})
