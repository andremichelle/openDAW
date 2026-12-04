import {BoxGraph, DeviceFields, EffectDeviceSchemaBox, Field, Int32Field, Float32Field} from "@opendaw/lib-box"
import {Arrays, INVERSE_SQRT_2, int, isInstanceOf, panic, Unhandled, UUID} from "@opendaw/lib-std"
import {IconSymbol, Pointers} from "@opendaw/studio-enums"
import {
    ArpeggioDeviceBox,
    AudioEffectCompositeBox,
    AudioFxBundlerBox,
    MidiFxBundlerBox,
    AudioEffectCompositeCellBox,
    AudioSinkDeviceBox,
    AutotuneDeviceBox,
    CompressorDeviceBox,
    ConvolverDeviceBox,
    DattorroReverbDeviceBox,
    DelayDeviceBox,
    FrequencySplitBox,
    MidSideCompositeBox,
    GateDeviceBox,
    MaximizerDeviceBox,
    NeuralAmpDeviceBox,
    NoteFilterDeviceBox,
    RevampDeviceBox,
    ScaleMatrixDeviceBox,
    ChordKeysDeviceBox,
    SpielwerkDeviceBox,
    StereoCompositeBox,
    StereoToolDeviceBox,
    TidalDeviceBox,
    VocoderDeviceBox,
    WerkstattDeviceBox,
    RootBox,
    ZeitgeistDeviceBox
} from "@opendaw/studio-boxes"
import {InstrumentFactories, PluginDevices} from "@opendaw/studio-adapters"
import {AudioEffects, Instruments, MIDIEffects} from "../../Api"

export type MIDIEffectBox =
    | ArpeggioDeviceBox | NoteFilterDeviceBox | ScaleMatrixDeviceBox | ChordKeysDeviceBox | EffectDeviceSchemaBox | ZeitgeistDeviceBox
    | SpielwerkDeviceBox | MidiFxBundlerBox

export type AudioEffectBox =
    | AutotuneDeviceBox | CompressorDeviceBox | ConvolverDeviceBox | DattorroReverbDeviceBox
    | DelayDeviceBox | EffectDeviceSchemaBox | GateDeviceBox | MaximizerDeviceBox | NeuralAmpDeviceBox | RevampDeviceBox
    | StereoToolDeviceBox | TidalDeviceBox | VocoderDeviceBox
    | WerkstattDeviceBox | AudioEffectCompositeBox | StereoCompositeBox | MidSideCompositeBox | FrequencySplitBox | AudioSinkDeviceBox
    | AudioFxBundlerBox

export namespace DeviceBoxes {
    const STEREO_ENTRY_COUNT = 2
    const MID_SIDE_ENTRY_COUNT = 2
    const FREQUENCY_SPLIT_ENTRY_COUNT = 4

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
                return ArpeggioDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                    box.version.setValue(1)
                })
            case "FxBundler":
                return MidiFxBundlerBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "Pitch":
                return PluginDevices.createEffect(boxGraph, "PitchDeviceBox", UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "NoteFilter":
                return NoteFilterDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "ScaleMatrix":
                return ScaleMatrixDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "ChordKeys":
                return ChordKeysDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "Euclid":
                return PluginDevices.createEffect(boxGraph, "EuclidDeviceBox", UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                    DeviceFields.typed(box, "seed", Int32Field).setValue(Math.floor(Math.random() * 0x7FFF0000))
                })
            case "Velocity":
                return PluginDevices.createEffect(boxGraph, "VelocityDeviceBox", UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "Zeitgeist": {
                const rootBox = boxGraph.boxes().find((box): box is RootBox => isInstanceOf(box, RootBox))
                return ZeitgeistDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    rootBox?.groove.targetVertex.ifSome(global => box.groove.refer(global.box))
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            }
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
                return AutotuneDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "Compressor":
                return CompressorDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "Convolver":
                return ConvolverDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "Corrode":
                return PluginDevices.createEffect(boxGraph, "CorrodeDeviceBox", UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "Crusher":
                return PluginDevices.createEffect(boxGraph, "CrusherDeviceBox", UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "Tuner":
                return PluginDevices.createEffect(boxGraph, "TunerDeviceBox", UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "DattorroReverb":
                return DattorroReverbDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "Delay":
                return DelayDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                    box.version.setValue(1)
                })
            case "Fold":
                return PluginDevices.createEffect(boxGraph, "FoldDeviceBox", UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "Gate":
                return GateDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "Maximizer":
                return MaximizerDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "NeuralAmp":
                return NeuralAmpDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "Revamp":
                return RevampDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.highPass.frequency.setInitValue(40.0)
                    box.highPass.order.setInitValue(1)
                    box.highPass.q.setInitValue(Math.SQRT1_2)
                    box.highPass.enabled.setInitValue(true)
                    box.lowShelf.frequency.setInitValue(80.0)
                    box.lowShelf.gain.setInitValue(6)
                    box.lowBell.frequency.setInitValue(120.0)
                    box.lowBell.gain.setInitValue(6)
                    box.lowBell.q.setInitValue(INVERSE_SQRT_2)
                    box.midBell.frequency.setInitValue(640.0)
                    box.midBell.q.setInitValue(INVERSE_SQRT_2)
                    box.midBell.gain.setInitValue(6)
                    box.highBell.frequency.setInitValue(3600.0)
                    box.highBell.q.setInitValue(INVERSE_SQRT_2)
                    box.highBell.gain.setInitValue(6)
                    box.highShelf.frequency.setInitValue(10000.0)
                    box.highShelf.gain.setInitValue(6)
                    box.lowPass.frequency.setInitValue(15000.0)
                    box.lowPass.order.setInitValue(1)
                    box.lowPass.q.setInitValue(Math.SQRT1_2)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "Reverb":
                return PluginDevices.createEffect(boxGraph, "ReverbDeviceBox", UUID.generate(), box => {
                    box.label.setValue(label)
                    DeviceFields.typed(box, "preDelay", Float32Field).setInitValue(0.001)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "StereoTool":
                return StereoToolDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "Tidal":
                return TidalDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.depth.setValue(0.75)
                    box.host.refer(host)
                })
            case "Vocoder":
                return VocoderDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "Waveshaper":
                return PluginDevices.createEffect(boxGraph, "WaveshaperDeviceBox", UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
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
