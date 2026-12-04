import {describe, expect, it} from "vitest"
import {Option, UUID} from "@opendaw/lib-std"
import {AudioFxBundlerBox, AudioUnitBox, CaptureAudioBox, CaptureMidiBox, MidiFxBundlerBox} from "@opendaw/studio-boxes"
import {PluginDevices} from "../plugins/PluginDevices"
import {AudioUnitType} from "@opendaw/studio-enums"
import {ProjectSkeleton} from "../project/ProjectSkeleton"
import {AudioUnitFactory} from "../factories/AudioUnitFactory"
import {PresetEncoder} from "./PresetEncoder"
import {PresetDecoder} from "./PresetDecoder"
import {PresetHeader} from "./PresetHeader"
import {EffectDeviceSchemaBox} from "@opendaw/lib-box"

// Chain presets are replaced by the FX Bundler: an old chain preset loads as one bundler holding its chain,
// a single device preset (a saved bundler included) loads as that device.
describe("PresetDecoder (chain presets load as an FX Bundler)", () => {
    const createUnit = (midi: boolean) => {
        const skeleton = ProjectSkeleton.empty({createDefaultUser: false, createOutputMaximizer: false})
        const {boxGraph} = skeleton
        boxGraph.beginTransaction()
        const capture = midi ? CaptureMidiBox.create(boxGraph, UUID.generate()) : CaptureAudioBox.create(boxGraph, UUID.generate())
        const unit = AudioUnitFactory.create(skeleton, AudioUnitType.Instrument, Option.wrap(capture))
        boxGraph.endTransaction()
        return {boxGraph, unit}
    }

    const encodeAudioChain = (): ArrayBuffer => {
        const {boxGraph, unit} = createUnit(false)
        boxGraph.beginTransaction()
        const crusher = PluginDevices.createEffect(boxGraph, "CrusherDeviceBox", UUID.generate(), box => {
            box.host.refer(unit.audioEffects)
            box.index.setValue(0)
        })
        const stereoTool = PluginDevices.createEffect(boxGraph, "StereoToolDeviceBox", UUID.generate(), box => {
            box.host.refer(unit.audioEffects)
            box.index.setValue(1)
        })
        boxGraph.endTransaction()
        return PresetEncoder.encodeEffects([crusher, stereoTool], PresetHeader.ChainKind.Audio) as ArrayBuffer
    }

    const insert = (bytes: ArrayBuffer, midi: boolean, existing: number) => {
        const {boxGraph, unit} = createUnit(midi)
        boxGraph.beginTransaction()
        const field = midi ? unit.midiEffects : unit.audioEffects
        for (let index = 0; index < existing; index++) {
            if (midi) {
                PluginDevices.createEffect(boxGraph, "PitchDeviceBox", UUID.generate(), box => {
                    box.host.refer(unit.midiEffects)
                    box.index.setValue(index)
                })
            } else {
                PluginDevices.createEffect(boxGraph, "StereoToolDeviceBox", UUID.generate(), box => {
                    box.host.refer(unit.audioEffects)
                    box.index.setValue(index)
                })
            }
        }
        const attempt = PresetDecoder.insertEffectChain(bytes, field, 1, midi ? PresetHeader.ChainKind.Midi : PresetHeader.ChainKind.Audio)
        boxGraph.endTransaction()
        expect(attempt.isFailure(), "the preset inserts").toBe(false)
        return {boxGraph, unit}
    }

    it("an audio chain preset becomes one bundler at the insert index, holding the chain in order", () => {
        const {boxGraph, unit} = insert(encodeAudioChain(), false, 2)
        const top = unit.audioEffects.pointerHub.incoming().map(({box}) => box)
        expect(top.length).toBe(3)
        const bundler = top.find(box => box instanceof AudioFxBundlerBox)
        expect(bundler).toBeInstanceOf(AudioFxBundlerBox)
        if (!(bundler instanceof AudioFxBundlerBox)) {return}
        expect(bundler.index.getValue()).toBe(1)
        expect(top.filter(box => box !== bundler).map(box => (box instanceof EffectDeviceSchemaBox && box.name === "StereoToolDeviceBox") && box.index.getValue()).sort())
            .toStrictEqual([0, 2])
        const inner = bundler.audioEffects.pointerHub.incoming().map(({box}) => box)
            .toSorted((left, right) => ((left instanceof EffectDeviceSchemaBox && left.name === "CrusherDeviceBox") ? 0 : 1) - ((right instanceof EffectDeviceSchemaBox && right.name === "CrusherDeviceBox") ? 0 : 1))
        expect(inner.length).toBe(2)
        expect(inner[0]).toBeInstanceOf(EffectDeviceSchemaBox)
        expect(inner[0].name).toBe("CrusherDeviceBox")
        expect(inner[1]).toBeInstanceOf(EffectDeviceSchemaBox)
        expect(inner[1]?.name).toBe("StereoToolDeviceBox")
        expect(inner.map(box => (box instanceof EffectDeviceSchemaBox && box.name === "CrusherDeviceBox") || (box instanceof EffectDeviceSchemaBox && box.name === "StereoToolDeviceBox") ? box.index.getValue() : -1))
            .toStrictEqual([0, 1])
        expect(boxGraph.boxes()
            .filter(box => box instanceof AudioUnitBox && box.type.getValue() !== AudioUnitType.Output).length).toBe(1)
    })

    it("a MIDI chain preset becomes one MIDI bundler", () => {
        const {boxGraph, unit} = createUnit(true)
        boxGraph.beginTransaction()
        const arp = PluginDevices.createEffect(boxGraph, "ArpeggioDeviceBox", UUID.generate(), box => {
            box.host.refer(unit.midiEffects)
            box.index.setValue(0)
        })
        const pitch = PluginDevices.createEffect(boxGraph, "PitchDeviceBox", UUID.generate(), box => {
            box.host.refer(unit.midiEffects)
            box.index.setValue(1)
        })
        boxGraph.endTransaction()
        const bytes = PresetEncoder.encodeEffects([arp, pitch], PresetHeader.ChainKind.Midi) as ArrayBuffer
        const target = insert(bytes, true, 0)
        const top = target.unit.midiEffects.pointerHub.incoming().map(({box}) => box)
        expect(top.length).toBe(1)
        expect(top[0]).toBeInstanceOf(MidiFxBundlerBox)
        if (!(top[0] instanceof MidiFxBundlerBox)) {return}
        expect(top[0].midiEffects.pointerHub.incoming().length).toBe(2)
    })

    it("a single device preset inserts that device, not a bundler", () => {
        const {boxGraph, unit} = createUnit(false)
        boxGraph.beginTransaction()
        const crusher = PluginDevices.createEffect(boxGraph, "CrusherDeviceBox", UUID.generate(), box => {
            box.host.refer(unit.audioEffects)
            box.index.setValue(0)
        })
        boxGraph.endTransaction()
        const bytes = PresetEncoder.encodeEffects([crusher], PresetHeader.ChainKind.Audio) as ArrayBuffer
        const target = insert(bytes, false, 0)
        const top = target.unit.audioEffects.pointerHub.incoming().map(({box}) => box)
        expect(top.length).toBe(1)
        expect(top[0]).toBeInstanceOf(EffectDeviceSchemaBox)
        expect(top[0].name).toBe("CrusherDeviceBox")
    })

    it("a saved bundler round-trips with its chain", () => {
        const {boxGraph, unit} = createUnit(false)
        boxGraph.beginTransaction()
        const bundler = AudioFxBundlerBox.create(boxGraph, UUID.generate(), box => {
            box.host.refer(unit.audioEffects)
            box.index.setValue(0)
            box.dry.setValue(-6.0)
        })
        PluginDevices.createEffect(boxGraph, "CrusherDeviceBox", UUID.generate(), box => {
            box.host.refer(bundler.audioEffects)
            box.index.setValue(0)
        })
        PluginDevices.createEffect(boxGraph, "StereoToolDeviceBox", UUID.generate(), box => {
            box.host.refer(bundler.audioEffects)
            box.index.setValue(1)
        })
        boxGraph.endTransaction()
        const bytes = PresetEncoder.encodeEffects([bundler], PresetHeader.ChainKind.Audio) as ArrayBuffer
        const target = insert(bytes, false, 0)
        const top = target.unit.audioEffects.pointerHub.incoming().map(({box}) => box)
        expect(top.length).toBe(1)
        expect(top[0]).toBeInstanceOf(AudioFxBundlerBox)
        if (!(top[0] instanceof AudioFxBundlerBox)) {return}
        expect(top[0].dry.getValue()).toBe(-6.0)
        expect(top[0].audioEffects.pointerHub.incoming().length).toBe(2)
        expect(target.boxGraph.boxes().filter(box => box instanceof AudioFxBundlerBox).length).toBe(1)
    })
})
