import {Box, BoxGraph, EffectDeviceSchemaBox, Field, DeviceFields, Int32Field} from "@opendaw/lib-box"
import {Arrays, int, isDefined, isInstanceOf, panic, Unhandled, UUID} from "@opendaw/lib-std"
import {IconSymbol, Pointers} from "@opendaw/studio-enums"
import {AudioEffectCompositeBox, AudioFxBundlerBox, MidiFxBundlerBox, AudioEffectCompositeCellBox, AudioSinkDeviceBox, FrequencySplitBox, MidSideCompositeBox, NeuralAmpDeviceBox, SpielwerkDeviceBox, StereoCompositeBox, WerkstattDeviceBox, RootBox} from "@opendaw/studio-boxes"
import {InstrumentFactories, PluginDevices} from "@opendaw/studio-adapters"
import {AudioEffects, Instruments, MIDIEffects} from "../../Api"

export type MIDIEffectBox =
    | EffectDeviceSchemaBox
    | SpielwerkDeviceBox | MidiFxBundlerBox

export type AudioEffectBox =
   
    | EffectDeviceSchemaBox | NeuralAmpDeviceBox
   
    | WerkstattDeviceBox | AudioEffectCompositeBox | StereoCompositeBox | MidSideCompositeBox | FrequencySplitBox | AudioSinkDeviceBox
    | AudioFxBundlerBox

export namespace DeviceBoxes {
    const STEREO_ENTRY_COUNT = 2
    const MID_SIDE_ENTRY_COUNT = 2
    const FREQUENCY_SPLIT_ENTRY_COUNT = 4

    // the project boxes a plugin's plugin.json may refer a new device to, as the studio's factories name them
    const projectTargets = (boxGraph: BoxGraph): Readonly<Record<string, Box>> => {
        const rootBox = boxGraph.boxes().find((box): box is RootBox => isInstanceOf(box, RootBox))
        return isDefined(rootBox) ? rootBox.groove.targetVertex.mapOr((target): Readonly<Record<string, Box>> => ({groove: target.box}), {}) : {}
    }

    export const MIDIEffectLabels: Record<keyof MIDIEffects, string> = {
        Arpeggio: "Arpeggio",
        Pitch: "Pitch",
        NoteFilter: "Filter",
        ScaleMatrix: "Scale Matrix",
        ChordKeys: "Chord Keys",
        Euclid: "Euclid",
        Velocity: "Velocity",
        Zeitgeist: "Zeitgeist",
        Spielwerk: "Spielwerk",
        FxBundler: "FX Bundler"
    }

    export const AudioEffectLabels: Record<keyof AudioEffects, string> = {
        Autotune: "Autotune", Compressor: "Compressor", Convolver: "Convolver", Corrode: "Corrode", Crusher: "Crusher",
        DattorroReverb: "Dattorro Reverb", Delay: "Delay", Fold: "Fold", Gate: "Gate", Maximizer: "Maximizer",
        NeuralAmp: "Tone3000", Revamp: "Revamp", Reverb: "Reverb", StereoTool: "Stereo Tool", Tidal: "Tidal", Tuner: "Tuner",
        Vocoder: "Vocoder", Waveshaper: "Waveshaper", Werkstatt: "Werkstatt", Composite: "FX Composite",
        StereoSplit: "Stereo Split", MidSideSplit: "Mid/Side Split", FrequencySplit: "Frequency Split", Sink: "Sink",
        FxBundler: "FX Bundler"
    }

    export const midiEffectKeyOf = (boxName: string): keyof MIDIEffects => {
        switch (boxName) {
            case "ArpeggioDeviceBox": return "Arpeggio"
            case "PitchDeviceBox": return "Pitch"
            case "NoteFilterDeviceBox": return "NoteFilter"
            case "ScaleMatrixDeviceBox": return "ScaleMatrix"
            case "ChordKeysDeviceBox": return "ChordKeys"
            case "EuclidDeviceBox": return "Euclid"
            case "VelocityDeviceBox": return "Velocity"
            case "ZeitgeistDeviceBox": return "Zeitgeist"
            case "SpielwerkDeviceBox": return "Spielwerk"
            case "MidiFxBundlerBox": return "FxBundler"
            default: return panic(`Unknown midi-effect box '${boxName}'`)
        }
    }

    export const audioEffectKeyOf = (boxName: string): keyof AudioEffects => {
        switch (boxName) {
            case "AutotuneDeviceBox": return "Autotune"
            case "CompressorDeviceBox": return "Compressor"
            case "ConvolverDeviceBox": return "Convolver"
            case "CorrodeDeviceBox": return "Corrode"
            case "CrusherDeviceBox": return "Crusher"
            case "TunerDeviceBox": return "Tuner"
            case "DattorroReverbDeviceBox": return "DattorroReverb"
            case "DelayDeviceBox": return "Delay"
            case "FoldDeviceBox": return "Fold"
            case "GateDeviceBox": return "Gate"
            case "MaximizerDeviceBox": return "Maximizer"
            case "NeuralAmpDeviceBox": return "NeuralAmp"
            case "RevampDeviceBox": return "Revamp"
            case "ReverbDeviceBox": return "Reverb"
            case "StereoToolDeviceBox": return "StereoTool"
            case "TidalDeviceBox": return "Tidal"
            case "VocoderDeviceBox": return "Vocoder"
            case "WaveshaperDeviceBox": return "Waveshaper"
            case "WerkstattDeviceBox": return "Werkstatt"
            case "AudioEffectCompositeBox": return "Composite"
            case "StereoCompositeBox": return "StereoSplit"
            case "MidSideCompositeBox": return "MidSideSplit"
            case "FrequencySplitBox": return "FrequencySplit"
            case "AudioSinkDeviceBox": return "Sink"
            case "AudioFxBundlerBox": return "FxBundler"
            default: return panic(`Unknown audio-effect box '${boxName}'`)
        }
    }

    export const instrumentKeyOf = (boxName: string): keyof Instruments => {
        switch (boxName) {
            case "VaporisateurDeviceBox": return "Vaporisateur"
            case "PlayfieldDeviceBox": return "Playfield"
            case "NanoDeviceBox": return "Nano"
            case "SamplerDeviceBox": return "Sampler"
            case "SoundfontDeviceBox": return "Soundfont"
            case "MIDIOutputDeviceBox": return "MIDIOutput"
            case "TapeDeviceBox": return "Tape"
            case "NeonDeviceBox": return "Neon"
            case "TubularDeviceBox": return "Tubular"
            case "SurgeonDeviceBox": return "Surgeon"
            case "OpenDrumKickDeviceBox": return "OpenDrumKick"
            case "OpenDrumSnareDeviceBox": return "OpenDrumSnare"
            case "OpenDrumClapDeviceBox": return "OpenDrumClap"
            case "OpenDrumTomDeviceBox": return "OpenDrumTom"
            case "OpenDrumRimDeviceBox": return "OpenDrumRim"
            case "OpenDrumHatDeviceBox": return "OpenDrumHat"
            case "OpenDrumShakerDeviceBox": return "OpenDrumShaker"
            case "OpenDrumCymbalDeviceBox": return "OpenDrumCymbal"
            case "OpenDrumBellDeviceBox": return "OpenDrumBell"
            case "OpenDrumPercDeviceBox": return "OpenDrumPerc"
            case "CubedDeviceBox": return "Cubed"
            case "GuitarDeviceBox": return "Guitar"
            case "ApparatDeviceBox": return "Apparat"
            case "InstrumentCompositeBox": return "InstrumentComposite"
            default: return panic(`Unknown instrument box '${boxName}'`)
        }
    }

    export const isMIDIEffectBox = (boxName: string): boolean =>
        ["ArpeggioDeviceBox", "PitchDeviceBox", "NoteFilterDeviceBox", "ScaleMatrixDeviceBox", "ChordKeysDeviceBox", "EuclidDeviceBox", "VelocityDeviceBox", "ZeitgeistDeviceBox",
            "SpielwerkDeviceBox", "MidiFxBundlerBox"]
            .includes(boxName)

    export const isAudioEffectBox = (boxName: string): boolean =>
        ["AutotuneDeviceBox", "CompressorDeviceBox", "ConvolverDeviceBox", "CorrodeDeviceBox", "CrusherDeviceBox",
            "DattorroReverbDeviceBox", "DelayDeviceBox", "FoldDeviceBox", "GateDeviceBox", "MaximizerDeviceBox",
            "NeuralAmpDeviceBox", "RevampDeviceBox", "ReverbDeviceBox", "StereoToolDeviceBox", "TidalDeviceBox",
            "VocoderDeviceBox", "WaveshaperDeviceBox", "WerkstattDeviceBox", "AudioEffectCompositeBox",
            "StereoCompositeBox", "MidSideCompositeBox", "FrequencySplitBox", "AudioSinkDeviceBox", "AudioFxBundlerBox"].includes(boxName)

    export const isInstrumentBox = (boxName: string): boolean =>
        ["VaporisateurDeviceBox", "PlayfieldDeviceBox", "NanoDeviceBox", "SamplerDeviceBox", "SoundfontDeviceBox",
            "MIDIOutputDeviceBox", "TapeDeviceBox", "NeonDeviceBox", "TubularDeviceBox", "SurgeonDeviceBox", "CubedDeviceBox", "GuitarDeviceBox", "ApparatDeviceBox",
            "OpenDrumKickDeviceBox", "OpenDrumSnareDeviceBox", "OpenDrumClapDeviceBox", "OpenDrumTomDeviceBox",
            "OpenDrumRimDeviceBox", "OpenDrumHatDeviceBox", "OpenDrumShakerDeviceBox", "OpenDrumCymbalDeviceBox",
            "OpenDrumBellDeviceBox", "OpenDrumPercDeviceBox",
            "InstrumentCompositeBox"]
            .includes(boxName)

    export const createInstrument = (boxGraph: BoxGraph,
                                     key: keyof Instruments,
                                     host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                                     label: string) => {
        const factory = InstrumentFactories.Named[key]
        return factory.create(boxGraph, host, label, factory.defaultIcon)
    }

    export const createMIDIEffect = (boxGraph: BoxGraph,
                                     key: keyof MIDIEffects,
                                     host: Field<Pointers.MIDIEffectHost>,
                                     index: int): MIDIEffectBox => {
        const label = MIDIEffectLabels[key]
        switch (key) {
            case "Arpeggio":
                return PluginDevices.createEffect(boxGraph, "ArpeggioDeviceBox", UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                    DeviceFields.typed(box, "version", Int32Field).setValue(1)
                })
            case "FxBundler":
                return MidiFxBundlerBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "Pitch":
                return PluginDevices.createStockEffect(boxGraph, "PitchDeviceBox", host, index, label, projectTargets(boxGraph))
            case "NoteFilter":
                return PluginDevices.createStockEffect(boxGraph, "NoteFilterDeviceBox", host, index, label, projectTargets(boxGraph))
            case "ScaleMatrix":
                return PluginDevices.createStockEffect(boxGraph, "ScaleMatrixDeviceBox", host, index, label, projectTargets(boxGraph))
            case "ChordKeys":
                return PluginDevices.createStockEffect(boxGraph, "ChordKeysDeviceBox", host, index, label, projectTargets(boxGraph))
            case "Euclid":
                return PluginDevices.createStockEffect(boxGraph, "EuclidDeviceBox", host, index, label, projectTargets(boxGraph))
            case "Velocity":
                return PluginDevices.createStockEffect(boxGraph, "VelocityDeviceBox", host, index, label, projectTargets(boxGraph))
            case "Zeitgeist":
                return PluginDevices.createStockEffect(boxGraph, "ZeitgeistDeviceBox", host, index, label, projectTargets(boxGraph))
            case "Spielwerk":
                return SpielwerkDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            default:
                return Unhandled(key)
        }
    }

    export const createAudioEffect = (boxGraph: BoxGraph,
                                      key: keyof AudioEffects,
                                      host: Field<Pointers.AudioEffectHost>,
                                      index: int): AudioEffectBox => {
        const label = AudioEffectLabels[key]
        switch (key) {
            case "Autotune":
                return PluginDevices.createStockEffect(boxGraph, "AutotuneDeviceBox", host, index, label, projectTargets(boxGraph))
            case "Compressor":
                return PluginDevices.createStockEffect(boxGraph, "CompressorDeviceBox", host, index, label, projectTargets(boxGraph))
            case "Convolver":
                return PluginDevices.createStockEffect(boxGraph, "ConvolverDeviceBox", host, index, label, projectTargets(boxGraph))
            case "Corrode":
                return PluginDevices.createStockEffect(boxGraph, "CorrodeDeviceBox", host, index, label, projectTargets(boxGraph))
            case "Crusher":
                return PluginDevices.createStockEffect(boxGraph, "CrusherDeviceBox", host, index, label, projectTargets(boxGraph))
            case "Tuner":
                return PluginDevices.createStockEffect(boxGraph, "TunerDeviceBox", host, index, label, projectTargets(boxGraph))
            case "DattorroReverb":
                return PluginDevices.createStockEffect(boxGraph, "DattorroReverbDeviceBox", host, index, label, projectTargets(boxGraph))
            case "Delay":
                return PluginDevices.createEffect(boxGraph, "DelayDeviceBox", UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                    DeviceFields.typed(box, "version", Int32Field).setValue(1)
                })
            case "Fold":
                return PluginDevices.createStockEffect(boxGraph, "FoldDeviceBox", host, index, label, projectTargets(boxGraph))
            case "Gate":
                return PluginDevices.createStockEffect(boxGraph, "GateDeviceBox", host, index, label, projectTargets(boxGraph))
            case "Maximizer":
                return PluginDevices.createStockEffect(boxGraph, "MaximizerDeviceBox", host, index, label, projectTargets(boxGraph))
            case "NeuralAmp":
                return NeuralAmpDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "Revamp":
                return PluginDevices.createStockEffect(boxGraph, "RevampDeviceBox", host, index, label, projectTargets(boxGraph))
            case "Reverb":
                return PluginDevices.createStockEffect(boxGraph, "ReverbDeviceBox", host, index, label, projectTargets(boxGraph))
            case "StereoTool":
                return PluginDevices.createStockEffect(boxGraph, "StereoToolDeviceBox", host, index, label, projectTargets(boxGraph))
            case "Tidal":
                return PluginDevices.createStockEffect(boxGraph, "TidalDeviceBox", host, index, label, projectTargets(boxGraph))
            case "Vocoder":
                return PluginDevices.createStockEffect(boxGraph, "VocoderDeviceBox", host, index, label, projectTargets(boxGraph))
            case "Waveshaper":
                return PluginDevices.createStockEffect(boxGraph, "WaveshaperDeviceBox", host, index, label, projectTargets(boxGraph))
            case "Sink":
                return AudioSinkDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "Werkstatt":
                return WerkstattDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "FxBundler":
                return AudioFxBundlerBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "Composite":
                return AudioEffectCompositeBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "StereoSplit": {
                const composite = StereoCompositeBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
                Arrays.create(entryIndex => createCompositeEntry(boxGraph, composite.entries, entryIndex), STEREO_ENTRY_COUNT)
                return composite
            }
            case "MidSideSplit": {
                const composite = MidSideCompositeBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
                Arrays.create(entryIndex => createCompositeEntry(boxGraph, composite.entries, entryIndex), MID_SIDE_ENTRY_COUNT)
                return composite
            }
            case "FrequencySplit": {
                const composite = FrequencySplitBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
                Arrays.create(entryIndex => createCompositeEntry(boxGraph, composite.entries, entryIndex), FREQUENCY_SPLIT_ENTRY_COUNT)
                return composite
            }
            default:
                return Unhandled(key)
        }
    }

    export const createCompositeEntry = (boxGraph: BoxGraph,
                                         entries: Field<Pointers.AudioEffectCompositeCell>,
                                         index: int): AudioEffectCompositeCellBox =>
        AudioEffectCompositeCellBox.create(boxGraph, UUID.generate(), box => {
            box.composite.refer(entries)
            box.index.setValue(index)
        })

    export const iconName = (symbol: IconSymbol): string => IconSymbol.toName(symbol)
}
