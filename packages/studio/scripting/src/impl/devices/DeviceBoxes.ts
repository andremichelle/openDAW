import {Box, BoxGraph, EffectDeviceSchemaBox, Field, DeviceFields, Int32Field} from "@opendaw/lib-box"
import {Arrays, int, isDefined, isInstanceOf, Option, Optional, panic, UUID} from "@opendaw/lib-std"
import {IconSymbol, Pointers} from "@opendaw/studio-enums"
import {
    AudioEffectCompositeBox,
    AudioFxBundlerBox,
    MidiFxBundlerBox,
    AudioEffectCompositeCellBox,
    AudioSinkDeviceBox,
    FrequencySplitBox,
    MidSideCompositeBox,
    SpielwerkDeviceBox,
    StereoCompositeBox,
    WerkstattDeviceBox,
    RootBox
} from "@opendaw/studio-boxes"
import {InstrumentFactories, PluginCatalogue, PluginDevices, PluginManifest, TrackType} from "@opendaw/studio-adapters"
import {AudioEffects, Instruments, MIDIEffects} from "../../Api"
import {Guard} from "../Guard"

export type MIDIEffectBox =
    | EffectDeviceSchemaBox
    | SpielwerkDeviceBox | MidiFxBundlerBox

export type AudioEffectBox =
    | EffectDeviceSchemaBox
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
            case "KesselDeviceBox": return "Kessel"
            case "BernsteinDeviceBox": return "Bernstein"
            case "DidgeridooDeviceBox": return "Didgeridoo"
            case "HandpanDeviceBox": return "Handpan"
            case "KlangkreisDeviceBox": return "Klangkreis"
            case "ObertongesangDeviceBox": return "Obertongesang"
            case "MurmelDeviceBox": return "Murmel"
            case "KnarzDeviceBox": return "Knarz"
            case "SchnipselDeviceBox": return "Schnipsel"
            case "WummsDeviceBox": return "Wumms"
            case "ZappelDeviceBox": return "Zappel"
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
            "OpenDrumBellDeviceBox", "OpenDrumPercDeviceBox", "BernsteinDeviceBox", "DidgeridooDeviceBox", "HandpanDeviceBox", "KesselDeviceBox", "KlangkreisDeviceBox", "KnarzDeviceBox", "KorpusDeviceBox", "MurmelDeviceBox", "ObertongesangDeviceBox", "SchnipselDeviceBox", "WummsDeviceBox", "ZappelDeviceBox",
            "InstrumentCompositeBox"]
            .includes(boxName)

    // a plugin from a file by its key, scripts reach its devices untyped
    const addedOf = (key: string, kind: PluginManifest["kind"]): Option<PluginManifest> =>
        Option.wrap(PluginCatalogue.added.find(manifest => manifest.key === key && manifest.kind === kind))

    const addedKeys = (kind: PluginManifest["kind"]): ReadonlyArray<string> =>
        PluginCatalogue.added.filter(manifest => manifest.kind === kind).map(({key}) => key)

    export const guardMIDIEffect = (key: string): void => {
        Guard.oneOf(key, [...Object.keys(MIDIEffectLabels), ...addedKeys("midi-effect")], "key")
    }

    export const guardAudioEffect = (key: string): void => {
        Guard.oneOf(key, [...Object.keys(AudioEffectLabels), ...addedKeys("audio-effect")], "key")
    }

    export const guardInstrument = (key: string): void => {
        Guard.oneOf(key, [...Object.keys(InstrumentFactories.Named), ...addedKeys("instrument")], "key")
    }

    export type InstrumentFacts = { readonly trackType: TrackType, readonly defaultName: string }

    export const instrumentFacts = (key: keyof Instruments): InstrumentFacts => {
        if (Object.hasOwn(InstrumentFactories.Named, key)) {
            const {trackType, defaultName} = InstrumentFactories.Named[key]
            return {trackType, defaultName}
        }
        const {schema, name} = addedOf(key, "instrument").unwrap(`Unknown instrument '${key}'`)
        return {trackType: schema?.tags?.content === "audio" ? TrackType.Audio : TrackType.Notes, defaultName: name}
    }

    // the track type of an instrument box: a stock instrument by its key, a plugin from a file by its box type
    export const trackTypeOfBox = (box: Box): TrackType => {
        const key = InstrumentFactories.keyOfBox(box)
        if (isDefined(key)) {return InstrumentFactories.Named[key].trackType}
        const added = PluginCatalogue.added.find(manifest => manifest.kind === "instrument" && manifest.boxType === box.name)
        return added?.schema?.tags?.content === "audio" ? TrackType.Audio : TrackType.Notes
    }

    export const createInstrument = (boxGraph: BoxGraph,
                                     key: keyof Instruments,
                                     host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                                     label: string) => {
        if (Object.hasOwn(InstrumentFactories.Named, key)) {
            const factory = InstrumentFactories.Named[key]
            return factory.create(boxGraph, host, label, factory.defaultIcon)
        }
        const {boxType, icon} = addedOf(key, "instrument").unwrap(`Unknown instrument '${key}'`)
        return PluginDevices.createStockInstrument(boxGraph, boxType, host, label, icon, PluginDevices.projectTargets(boxGraph))
    }

    export const createMIDIEffect = (boxGraph: BoxGraph,
                                     key: keyof MIDIEffects,
                                     host: Field<Pointers.MIDIEffectHost>,
                                     index: int): MIDIEffectBox => {
        const label = MIDIEffectLabels[key]
        switch (key) {
            case "Arpeggio":
                return PluginDevices.createStockEffect(boxGraph, "ArpeggioDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "FxBundler":
                return MidiFxBundlerBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            case "Pitch":
                return PluginDevices.createStockEffect(boxGraph, "PitchDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "NoteFilter":
                return PluginDevices.createStockEffect(boxGraph, "NoteFilterDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "ScaleMatrix":
                return PluginDevices.createStockEffect(boxGraph, "ScaleMatrixDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "ChordKeys":
                return PluginDevices.createStockEffect(boxGraph, "ChordKeysDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "Euclid":
                return PluginDevices.createStockEffect(boxGraph, "EuclidDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "Velocity":
                return PluginDevices.createStockEffect(boxGraph, "VelocityDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "Zeitgeist":
                return PluginDevices.createStockEffect(boxGraph, "ZeitgeistDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "Spielwerk":
                return SpielwerkDeviceBox.create(boxGraph, UUID.generate(), box => {
                    box.label.setValue(label)
                    box.index.setValue(index)
                    box.host.refer(host)
                })
            default:
                return addedOf(key, "midi-effect").match({
                    none: () => panic(`Unknown midi-effect '${key}'`),
                    some: ({boxType, name}) => PluginDevices.createStockEffect(boxGraph, boxType, host, index, name, PluginDevices.projectTargets(boxGraph))
                })
        }
    }

    export const createAudioEffect = (boxGraph: BoxGraph,
                                      key: keyof AudioEffects,
                                      host: Field<Pointers.AudioEffectHost>,
                                      index: int): AudioEffectBox => {
        const label = AudioEffectLabels[key]
        switch (key) {
            case "Autotune":
                return PluginDevices.createStockEffect(boxGraph, "AutotuneDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "Compressor":
                return PluginDevices.createStockEffect(boxGraph, "CompressorDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "Convolver":
                return PluginDevices.createStockEffect(boxGraph, "ConvolverDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "Corrode":
                return PluginDevices.createStockEffect(boxGraph, "CorrodeDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "Crusher":
                return PluginDevices.createStockEffect(boxGraph, "CrusherDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "Tuner":
                return PluginDevices.createStockEffect(boxGraph, "TunerDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "DattorroReverb":
                return PluginDevices.createStockEffect(boxGraph, "DattorroReverbDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "Delay":
                return PluginDevices.createStockEffect(boxGraph, "DelayDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "Fold":
                return PluginDevices.createStockEffect(boxGraph, "FoldDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "Gate":
                return PluginDevices.createStockEffect(boxGraph, "GateDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "Maximizer":
                return PluginDevices.createStockEffect(boxGraph, "MaximizerDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "NeuralAmp":
                return PluginDevices.createStockEffect(boxGraph, "NeuralAmpDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "Revamp":
                return PluginDevices.createStockEffect(boxGraph, "RevampDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "Reverb":
                return PluginDevices.createStockEffect(boxGraph, "ReverbDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "StereoTool":
                return PluginDevices.createStockEffect(boxGraph, "StereoToolDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "Tidal":
                return PluginDevices.createStockEffect(boxGraph, "TidalDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "Vocoder":
                return PluginDevices.createStockEffect(boxGraph, "VocoderDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
            case "Waveshaper":
                return PluginDevices.createStockEffect(boxGraph, "WaveshaperDeviceBox", host, index, label, PluginDevices.projectTargets(boxGraph))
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
                return addedOf(key, "audio-effect").match({
                    none: () => panic(`Unknown audio-effect '${key}'`),
                    some: ({boxType, name}) => PluginDevices.createStockEffect(boxGraph, boxType, host, index, name, PluginDevices.projectTargets(boxGraph))
                })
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
