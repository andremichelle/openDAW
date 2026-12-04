import {beforeAll, describe, expect, it} from "vitest"
import {installStockMigrations} from "../plugins/StockMigrations.test-helper"
import {Option, UUID, ValueMapping} from "@opendaw/lib-std"
import {
    AudioUnitBox,
    CaptureMidiBox,
    TrackBox,
    ValueEventBox,
    ValueEventCollectionBox,
    ValueRegionBox,
    VaporisateurDeviceBox
} from "@opendaw/studio-boxes"
import {AudioUnitType} from "@opendaw/studio-enums"
import {ProjectSkeleton} from "../project/ProjectSkeleton"
import {AudioUnitFactory} from "../factories/AudioUnitFactory"
import {TrackType} from "../timeline/TrackType"
import {PresetEncoder} from "./PresetEncoder"
import {PresetDecoder} from "./PresetDecoder"
import {PresetHeader} from "./PresetHeader"
import {PluginDevices} from "../plugins/PluginDevices"
import {EffectDeviceSchemaBox, DeviceFields, Float32Field, Int32Field} from "@opendaw/lib-box"

// A preset saved before the Arpeggio had 18 modes (version 0) must enter a project migrated, otherwise the
// next project load would migrate automation that was already drawn in the new units.
const buildLegacyPreset = (): ArrayBuffer => {
    const source = ProjectSkeleton.empty({createDefaultUser: false, createOutputMaximizer: false})
    const {boxGraph} = source
    boxGraph.beginTransaction()
    const capture = CaptureMidiBox.create(boxGraph, UUID.generate())
    const unit = AudioUnitFactory.create(source, AudioUnitType.Instrument, Option.wrap(capture))
    VaporisateurDeviceBox.create(boxGraph, UUID.generate(), box => box.host.refer(unit.input))
    const arp = PluginDevices.createEffect(boxGraph, "ArpeggioDeviceBox", UUID.generate(), box => {
        box.host.refer(unit.midiEffects)
        box.index.setValue(0)
        DeviceFields.typed(box, "modeIndex", Int32Field).setValue(1)
        DeviceFields.typed(box, "version", Int32Field).setValue(0)
    })
    PluginDevices.createEffect(boxGraph, "DelayDeviceBox", UUID.generate(), box => {
        box.host.refer(unit.audioEffects)
        box.index.setValue(0)
        DeviceFields.typed(box, "delayMusical", Float32Field).setValue(9)
        DeviceFields.typed(box, "version", Int32Field).setValue(0)
    })
    const track = TrackBox.create(boxGraph, UUID.generate(), box => {
        box.type.setValue(TrackType.Value)
        box.tracks.refer(unit.tracks)
        box.target.refer(DeviceFields.typed(arp, "modeIndex", Int32Field))
        box.index.setValue(0)
    })
    const events = ValueEventCollectionBox.create(boxGraph, UUID.generate())
    ValueRegionBox.create(boxGraph, UUID.generate(), box => {
        box.regions.refer(track.regions)
        box.events.refer(events.owners)
        box.duration.setValue(3840)
    })
    ValueEventBox.create(boxGraph, UUID.generate(), box => {
        box.events.refer(events.events)
        box.value.setValue(1.0)
    })
    boxGraph.endTransaction()
    return PresetEncoder.encode(unit, {includeTimeline: true}) as ArrayBuffer
}

const decodeInto = (bytes: ArrayBuffer) => {
    const target = ProjectSkeleton.empty({createDefaultUser: false, createOutputMaximizer: false})
    target.boxGraph.beginTransaction()
    PresetDecoder.decode(bytes, target)
    target.boxGraph.endTransaction()
    return target
}

// a Delay is a plugin, its migration comes with its migrate.js
beforeAll(installStockMigrations)

describe("PresetDecoder migrates versioned devices", () => {
    it("decode: a legacy arp arrives at version 1 with its automation remapped", () => {
        const {boxGraph} = decodeInto(buildLegacyPreset())
        const arp = boxGraph.boxes().find((box): box is EffectDeviceSchemaBox => (box instanceof EffectDeviceSchemaBox && box.name === "ArpeggioDeviceBox"))!
        expect(DeviceFields.typed(arp, "version", Int32Field).getValue()).toBe(1)
        expect(DeviceFields.typed(arp, "modeIndex", Int32Field).getValue()).toBe(1)
        const event = boxGraph.boxes().find((box): box is ValueEventBox => box instanceof ValueEventBox)!
        expect(ValueMapping.linearInteger(0, 17).y(event.value.getValue())).toBe(2)
    })
    it("decode: a legacy delay arrives at version 1", () => {
        const {boxGraph} = decodeInto(buildLegacyPreset())
        const delay = boxGraph.boxes().find((box): box is EffectDeviceSchemaBox => (box instanceof EffectDeviceSchemaBox && box.name === "DelayDeviceBox"))!
        expect(DeviceFields.typed(delay, "version", Int32Field).getValue()).toBe(1)
        expect(DeviceFields.typed(delay, "delayMusical", Float32Field).getValue()).toBe(8)
    })
    it("insertEffectChain: a legacy arp chain arrives at version 1", () => {
        const target = ProjectSkeleton.empty({createDefaultUser: false, createOutputMaximizer: false})
        const {boxGraph} = target
        boxGraph.beginTransaction()
        const capture = CaptureMidiBox.create(boxGraph, UUID.generate())
        const unit: AudioUnitBox = AudioUnitFactory.create(target, AudioUnitType.Instrument, Option.wrap(capture))
        const result = PresetDecoder.insertEffectChain(buildLegacyPreset(), unit.midiEffects, 0, PresetHeader.ChainKind.Midi)
        boxGraph.endTransaction()
        expect(result.isSuccess()).toBe(true)
        const arp = boxGraph.boxes().find((box): box is EffectDeviceSchemaBox => (box instanceof EffectDeviceSchemaBox && box.name === "ArpeggioDeviceBox"))!
        expect(DeviceFields.typed(arp, "version", Int32Field).getValue()).toBe(1)
        expect(DeviceFields.typed(arp, "modeIndex", Int32Field).getValue()).toBe(1)
    })
})
