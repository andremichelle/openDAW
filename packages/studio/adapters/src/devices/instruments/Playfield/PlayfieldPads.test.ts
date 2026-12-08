import {describe, expect, it} from "vitest"
import {isInstanceOf, Option, UUID} from "@opendaw/lib-std"
import {AudioFileBox, AudioUnitBox, InstrumentCompositeCellBox, PlayfieldDeviceBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton} from "../../../project/ProjectSkeleton"
import {PlayfieldPads} from "./PlayfieldPads"
import {InstrumentDeviceSchemaBox, DeviceFields, BooleanField, Float32Field, PointerField} from "@opendaw/lib-box"
import {PluginDevices} from "../../../plugins/PluginDevices"

const setup = () => {
    const {boxGraph, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    boxGraph.beginTransaction()
    const unit = AudioUnitBox.create(boxGraph, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
    })
    const playfield = PlayfieldDeviceBox.create(boxGraph, UUID.generate(), box => box.host.refer(unit.input))
    const file = AudioFileBox.create(boxGraph, UUID.generate(), box => box.fileName.setValue("kick.wav"))
    const pad = PlayfieldPads.create(boxGraph, playfield, file, 36, {exclude: true})
    boxGraph.endTransaction()
    return {boxGraph, playfield, file, pad}
}

const instrumentOf = (cell: InstrumentCompositeCellBox) => cell.instrument.pointerHub.incoming()[0].box

describe("PlayfieldPads", () => {
    it("creates a pad that plays like the former slot", () => {
        const {playfield, pad} = setup()
        expect(PlayfieldPads.isPad(pad)).toBe(true)
        expect([pad.index.getValue(), pad.key.getValue(), pad.exclude.getValue()]).toEqual([36, 60, true])
        expect(playfield.pads.pointerHub.incoming()).toHaveLength(1)
        const nano = instrumentOf(pad) as InstrumentDeviceSchemaBox
        expect([DeviceFields.typed(nano, "oneShot", BooleanField).getValue(), DeviceFields.typed(nano, "fixedPitch", BooleanField).getValue(), DeviceFields.typed(nano, "tail", BooleanField).getValue(), DeviceFields.typed(nano, "polyphone", BooleanField).getValue()])
            .toEqual([true, true, true, false])
        expect([DeviceFields.typed(nano, "loopFade", Float32Field).getValue(), DeviceFields.typed(nano, "volume", Float32Field).getValue(), nano.label.getValue()]).toEqual([expect.closeTo(0.001, 6), 0, "kick.wav"])
    })

    it("turns a pad playing another instrument back into a sample pad", () => {
        const {boxGraph, pad} = setup()
        boxGraph.beginTransaction()
        instrumentOf(pad).delete()
        PluginDevices.createInstrument(boxGraph, "VaporisateurDeviceBox", UUID.generate(), box => box.host.refer(pad.instrument))
        const file = AudioFileBox.create(boxGraph, UUID.generate(), box => box.fileName.setValue("snare.wav"))
        PlayfieldPads.playSample(boxGraph, pad, file)
        boxGraph.endTransaction()
        expect(pad.instrument.pointerHub.incoming()).toHaveLength(1)
        const nano = instrumentOf(pad)
        expect((nano instanceof InstrumentDeviceSchemaBox && nano.name === "NanoDeviceBox")).toBe(true)
        expect(DeviceFields.typed((nano as InstrumentDeviceSchemaBox), "file", PointerField).targetVertex.unwrap().box).toBe(file)
    })

    it("resets the pad and its Nano", () => {
        const {boxGraph, pad} = setup()
        const nano = instrumentOf(pad) as InstrumentDeviceSchemaBox
        boxGraph.beginTransaction()
        pad.gain.setValue(-12)
        pad.mute.setValue(true)
        DeviceFields.typed(nano, "attack", Float32Field).setValue(1.0)
        PlayfieldPads.resetParameters(pad, Option.wrap(nano))
        boxGraph.endTransaction()
        expect([pad.gain.getValue(), pad.mute.getValue(), pad.exclude.getValue()]).toEqual([0, false, false])
        expect(DeviceFields.typed(nano, "attack", Float32Field).getValue()).toBeCloseTo(0.001)
    })
})
