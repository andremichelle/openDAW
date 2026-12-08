// The generic adapters of plugin devices (plans/opendaw-plugins.md, steps 5 and 7), one per kind: they read the fields
// every device has by name, take the manual from the catalogue, build parameters from the schema (none for a
// placeholder) and find their device host in a real project.
import {describe, expect, it} from "vitest"
import {isDefined, panic, UUID} from "@opendaw/lib-std"
import {
    Box,
    BoxGraph,
    BoxSchema,
    DevicePlaceholderBox,
    DeviceSchemaBox,
    Field,
    PointerTypes,
    SchemaRegistry
} from "@opendaw/lib-box"
import {AudioUnitBox, CaptureMidiBox} from "@opendaw/studio-boxes"
import {AudioUnitType, Pointers} from "@opendaw/studio-enums"
import {ProjectSkeleton} from "../../project/ProjectSkeleton"
import {BoxAdaptersContext} from "../../BoxAdaptersContext"
import {BoxAdapters} from "../../BoxAdapters"
import {ParameterFieldAdapters} from "../../ParameterFieldAdapters"
import {PluginCatalogue} from "../../plugins/PluginCatalogue"
import {PluginAdapters} from "./PluginAdapters"
import {PluginAudioEffectAdapter} from "./PluginAudioEffectAdapter"
import {PluginMidiEffectAdapter} from "./PluginMidiEffectAdapter"
import {PluginInstrumentAdapter} from "./PluginInstrumentAdapter"
import {PluginFields} from "./PluginFields"
import {SchemaParameters} from "./SchemaParameters"
import {TrackType} from "../../timeline/TrackType"

const Automatable = {accepts: [Pointers.Automation], mandatory: false}

const deviceSchema = (name: string, kind: string, host: Pointers, extra: BoxSchema<PointerTypes>["class"]["fields"] = {}): BoxSchema<PointerTypes> => ({
    type: "box", tags: {type: "device", "device-type": kind},
    class: {
        name, fields: {
            1: {type: "pointer", name: "host", pointerType: host, mandatory: true},
            2: {type: "int32", name: "index", constraints: "index", unit: ""},
            3: {type: "string", name: "label"},
            4: {type: "boolean", name: "enabled", value: true},
            5: {type: "boolean", name: "minimized", value: false},
            ...extra
        }
    }
})

const MidiSchema = deviceSchema("AdapterTestMidiDeviceBox", "midi-effect", Pointers.MIDIEffectHost,
    {
        10: {type: "boolean", name: "latch", pointerRules: Automatable},
        11: {type: "object", name: "left", class: {name: "AdapterTestSide", fields: {1: {type: "boolean", name: "mute", pointerRules: Automatable}}}},
        12: {type: "object", name: "right", class: {name: "AdapterTestSide", fields: {1: {type: "boolean", name: "mute", pointerRules: Automatable}}}}
    })
const InstrumentSchema = deviceSchema("AdapterTestInstrumentBox", "instrument", Pointers.InstrumentHost,
    {6: {type: "string", name: "icon"}, 10: {type: "float32", name: "tone", pointerRules: Automatable, constraints: "unipolar", unit: ""}})
const MissingSchema = deviceSchema("AdapterTestMissingDeviceBox", "audio-effect", Pointers.AudioEffectHost)
const MissingMidiSchema = deviceSchema("AdapterTestMissingMidiBox", "midi-effect", Pointers.MIDIEffectHost)
const MissingInstrumentSchema = deviceSchema("AdapterTestMissingInstrumentBox", "instrument", Pointers.InstrumentHost,
    {6: {type: "string", name: "icon"}})
const OddSchema = deviceSchema("AdapterTestOddDeviceBox", "utility", Pointers.AudioEffectHost)
SchemaRegistry.register(MidiSchema)
SchemaRegistry.register(InstrumentSchema)
SchemaRegistry.register(OddSchema)
SchemaRegistry.registerPlaceholder({schema: MissingSchema, fieldRules: Automatable})
SchemaRegistry.registerPlaceholder({schema: MissingMidiSchema, fieldRules: Automatable})
SchemaRegistry.registerPlaceholder({schema: MissingInstrumentSchema, fieldRules: Automatable})

const project = () => {
    const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox, primaryAudioBusBox, rootBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    boxGraph.beginTransaction()
    const capture = CaptureMidiBox.create(boxGraph, UUID.generate())
    const instrumentUnit = AudioUnitBox.create(boxGraph, UUID.generate(), box => {
        box.type.setValue(AudioUnitType.Instrument)
        box.capture.refer(capture)
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
        box.index.setValue(1)
    })
    boxGraph.endTransaction()
    const parameterFieldAdapters = new ParameterFieldAdapters()
    const context: BoxAdaptersContext = {
        get boxGraph() {return boxGraph},
        get boxAdapters() {return adapters},
        get sampleManager() {return panic("unused")},
        get soundfontManager() {return panic("unused")},
        get rootBoxAdapter() {return panic("unused")},
        get timelineBoxAdapter() {return panic("unused")},
        get liveStreamReceiver() {return panic("unused")},
        get liveStreamBroadcaster() {return panic("unused")},
        get clipSequencing() {return panic("unused")},
        get parameterFieldAdapters() {return parameterFieldAdapters},
        get tempoMap() {return panic("unused")},
        get isMainThread() {return true},
        get isAudioContext() {return false},
        terminate: () => {}
    }
    const adapters = new BoxAdapters(context)
    const create = (name: string, host: Field): Box => {
        boxGraph.beginTransaction()
        const box = SchemaRegistry.create(boxGraph, name, UUID.generate(), created => {
            if (created instanceof DeviceSchemaBox || created instanceof DevicePlaceholderBox) {
                created.host.refer(host)
                created.label.setValue(name)
            }
        }).unwrap(name)
        boxGraph.endTransaction()
        return box
    }
    return {boxGraph, unit: primaryAudioUnitBox, instrumentUnit, context, adapters, create}
}

describe("plugin device adapters", () => {
    it("adapts an audio effect plugin: manual, fields, parameters, outputs and host", () => {
        const {unit, context, create} = project()
        const box = create("FoldDeviceBox", unit.audioEffects)
        if (!(box instanceof DeviceSchemaBox)) {return panic("no device box")}
        const adapter = PluginAdapters.create(context, box)
        expect(adapter).toBeInstanceOf(PluginAudioEffectAdapter)
        if (!(adapter instanceof PluginAudioEffectAdapter)) {return}
        expect(PluginAdapters.isPluginDevice(adapter)).toBe(true)
        expect([adapter.type, adapter.accepts, adapter.manualUrl]).toEqual(["audio-effect", "audio", "manuals/devices/audio/fold"])
        expect(adapter.box).toBe(box)
        expect(adapter.uuid).toBe(box.address.uuid)
        expect(adapter.address).toBe(box.address)
        expect([adapter.enabledField, adapter.minimizedField, adapter.host]).toEqual([box.enabled, box.minimized, box.host])
        expect(Array.from(adapter.labeledAudioOutputs()).map(({label, children}) => [label, children().isEmpty()]))
            .toEqual([["FoldDeviceBox", true]])
        expect(adapter.deviceHost().audioUnitBoxAdapter().box).toBe(unit)
        expect(adapter.audioUnitBoxAdapter().box).toBe(unit)
        adapter.terminate()
    })

    it("adapts a MIDI effect plugin with a switch", () => {
        const {unit, context, create} = project()
        const box = create("AdapterTestMidiDeviceBox", unit.midiEffects)
        if (!(box instanceof DeviceSchemaBox)) {return panic("no device box")}
        const adapter = PluginAdapters.create(context, box)
        if (!(adapter instanceof PluginMidiEffectAdapter)) {return panic("no midi effect adapter")}
        expect([adapter.type, adapter.accepts, adapter.manualUrl]).toEqual(["midi-effect", "midi", "manuals"])
        expect([adapter.box, adapter.uuid, adapter.address]).toEqual([box, box.address.uuid, box.address])
        expect([adapter.indexField, adapter.labelField, adapter.enabledField, adapter.minimizedField, adapter.host])
            .toEqual([box.index, box.label, box.enabled, box.minimized, box.host])
        expect(SchemaParameters.toggle(adapter.parameters, "latch").name).toBe("Latch")
        // a name two nested fields share addresses no parameter, its field does
        expect(() => SchemaParameters.toggle(adapter.parameters, "mute")).toThrow(/'mute' names 2 boolean parameters/)
        expect(() => SchemaParameters.knob(adapter.parameters, "latch")).toThrow(/no number parameter 'latch'/)
        const right = adapter.parameters.switches.find(({name}) => name === "Right Mute")
        expect(isDefined(right) && SchemaParameters.toggleOf(adapter.parameters, right.field)).toBe(right)
        expect(adapter.audioUnitBoxAdapter().box).toBe(unit)
        adapter.terminate()
    })

    it("adapts an instrument plugin with an icon and a knob", () => {
        const {instrumentUnit: unit, context, create} = project()
        const box = create("AdapterTestInstrumentBox", unit.input)
        if (!(box instanceof DeviceSchemaBox)) {return panic("no device box")}
        const adapter = PluginAdapters.create(context, box)
        if (!(adapter instanceof PluginInstrumentAdapter)) {return panic("no instrument adapter")}
        expect([adapter.type, adapter.accepts, adapter.manualUrl]).toEqual(["instrument", "midi", "manuals"])
        expect([adapter.box, adapter.uuid, adapter.address]).toEqual([box, box.address.uuid, box.address])
        expect([adapter.labelField, adapter.iconField, adapter.enabledField, adapter.minimizedField, adapter.host])
            .toEqual([box.label, PluginFields.icon(box), box.enabled, box.minimized, box.host])
        expect([adapter.defaultTrackType, adapter.acceptsMidiEvents]).toEqual([TrackType.Notes, true])
        expect(SchemaParameters.knob(adapter.parameters, "tone").name).toBe("Tone")
        expect(Array.from(adapter.labeledAudioOutputs()).map(({label, children}) => [label, children().isEmpty()]))
            .toEqual([["AdapterTestInstrumentBox", true]])
        expect(adapter.audioUnitBoxAdapter().box).toBe(unit)
        adapter.terminate()
    })

    it("adapts a missing plugin without parameters", () => {
        const {unit, context, create} = project()
        const box = create("AdapterTestMissingDeviceBox", unit.audioEffects)
        if (!(box instanceof DevicePlaceholderBox)) {return panic("no placeholder")}
        const adapter = PluginAdapters.create(context, box)
        if (!(adapter instanceof PluginAudioEffectAdapter)) {return panic("no audio effect adapter")}
        expect(adapter.parameters).toBe(SchemaParameters.None)
        expect(adapter.manualUrl).toBe("manuals")
        adapter.terminate()
    })

    it("adapts a missing MIDI effect and a missing instrument without parameters", () => {
        const {unit, instrumentUnit, context, create} = project()
        const placeholder = (box: Box): DevicePlaceholderBox => box instanceof DevicePlaceholderBox ? box : panic("no placeholder")
        const midi = PluginAdapters.create(context, placeholder(create("AdapterTestMissingMidiBox", unit.midiEffects)))
        const instrument = PluginAdapters.create(context, placeholder(create("AdapterTestMissingInstrumentBox", instrumentUnit.input)))
        expect(midi).toBeInstanceOf(PluginMidiEffectAdapter)
        expect(instrument).toBeInstanceOf(PluginInstrumentAdapter)
        expect([midi.parameters, instrument.parameters]).toEqual([SchemaParameters.None, SchemaParameters.None])
        midi.terminate()
        instrument.terminate()
    })

    it("refuses a device of a kind no plugin has", () => {
        const {unit, context, create} = project()
        const box = create("AdapterTestOddDeviceBox", unit.audioEffects)
        if (!(box instanceof DeviceSchemaBox)) {return panic("no device box")}
        expect(() => PluginAdapters.create(context, box)).toThrow(/unknown kind 'utility'/)
        expect(PluginAdapters.isPluginDevice(box)).toBe(false)
        expect(PluginCatalogue.byBoxType("AdapterTestOddDeviceBox").isEmpty()).toBe(true)
    })
})
