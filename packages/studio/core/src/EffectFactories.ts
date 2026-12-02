import {Arrays, int, isInstanceOf, Optional, UUID} from "@opendaw/lib-std"
import {Box, Field} from "@opendaw/lib-box"
import {
    ArpeggioDeviceBox,
    AudioUnitBox,
    EuclidDeviceBox,
    PlayfieldDeviceBox,
    AudioEffectCompositeBox,
    AudioEffectCompositeCellBox,
    AudioFxBundlerBox,
    MidiFxBundlerBox,
    AutotuneDeviceBox,
    CompressorDeviceBox,
    ConvolverDeviceBox,
    CrusherDeviceBox,
    CorrodeDeviceBox,
    DattorroReverbDeviceBox,
    DelayDeviceBox,
    FoldDeviceBox,
    FrequencySplitBox,
    MidSideCompositeBox,
    GateDeviceBox,
    MaximizerDeviceBox,
    ModularAudioInputBox,
    ModularAudioOutputBox,
    ModularBox,
    ModularDeviceBox,
    ModuleConnectionBox,
    NeuralAmpDeviceBox,
    NoteFilterDeviceBox,
    ScaleMatrixDeviceBox,
    ChordKeysDeviceBox,
    WclapDeviceBox,
    WclapMidiEffectBox,
    PitchDeviceBox,
    RevampDeviceBox,
    ReverbDeviceBox,
    StereoCompositeBox,
    StereoToolDeviceBox,
    AudioSinkDeviceBox,
    TidalDeviceBox,
    SpielwerkDeviceBox,
    TunerDeviceBox,
    VelocityDeviceBox,
    VocoderDeviceBox,
    WaveshaperDeviceBox,
    WerkstattDeviceBox,
    ZeitgeistDeviceBox
} from "@opendaw/studio-boxes"
import {IconSymbol} from "@opendaw/studio-enums"
import {DeviceManualUrls, Euclid as EuclidLanes, PlayfieldPads} from "@opendaw/studio-adapters"
import {EffectFactory} from "./EffectFactory"
import {EffectParameterDefaults} from "./EffectParameterDefaults"

export namespace EffectFactories {
    // the engine's distributor maps the fixed entries by index
    const STEREO_ENTRY_COUNT = 2
    const MID_SIDE_ENTRY_COUNT = 2
    const FREQUENCY_SPLIT_ENTRY_COUNT = 4

    export const Arpeggio: EffectFactory = {
        defaultName: "Arpeggio",
        defaultIcon: IconSymbol.Stack,
        briefDescription: "Arpeggiator",
        description: "Generates rhythmic note sequences from chords",
        manualPage: DeviceManualUrls.Arpeggio,
        separatorBefore: false,
        external: false,
        type: "midi",
        boxName: "ArpeggioDeviceBox",
        create: ({boxGraph}, hostField, index) =>
            ArpeggioDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Arpeggio")
                box.index.setValue(index)
                box.host.refer(hostField)
                box.version.setValue(1)
            })
    }

    export const NoteFilter: EffectFactory = {
        defaultName: "Filter",
        defaultIcon: IconSymbol.Piano,
        briefDescription: "Filter",
        description: "Passes a key range and transposes or sets the keys",
        manualPage: DeviceManualUrls.NoteFilter,
        separatorBefore: false,
        external: false,
        type: "midi",
        boxName: "NoteFilterDeviceBox",
        create: ({boxGraph}, hostField, index) =>
            NoteFilterDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Filter")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const ScaleMatrix: EffectFactory = {
        defaultName: "Scale Matrix",
        defaultIcon: IconSymbol.Piano,
        briefDescription: "Scale Quantiser",
        description: "Moves every note onto the nearest key of a scale",
        manualPage: DeviceManualUrls.ScaleMatrix,
        separatorBefore: false,
        external: false,
        type: "midi",
        boxName: "ScaleMatrixDeviceBox",
        create: ({boxGraph}, hostField, index) =>
            ScaleMatrixDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Scale Matrix")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const ChordKeys: EffectFactory = {
        defaultName: "Chord Keys",
        defaultIcon: IconSymbol.Piano,
        briefDescription: "Chord Player",
        description: "Plays the chords of a key from single keys",
        manualPage: DeviceManualUrls.ChordKeys,
        separatorBefore: false,
        external: false,
        type: "midi",
        boxName: "ChordKeysDeviceBox",
        create: ({boxGraph}, hostField, index) =>
            ChordKeysDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Chord Keys")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    // the lowest pad of the Playfield the effect plays into, key 60 into any other instrument
    const firstNote = (host: Field): int => {
        const unit = host.box
        if (!isInstanceOf(unit, AudioUnitBox)) {return 60}
        const keys = unit.input.pointerHub.incoming()
            .flatMap(({box}) => isInstanceOf(box, PlayfieldDeviceBox) ? PlayfieldPads.padsOf(box) : [])
            .map(pad => pad.index.getValue())
        return keys.length > 0 ? Math.min(...keys) : 60
    }

    export const Euclid: EffectFactory = {
        defaultName: "Euclid",
        defaultIcon: IconSymbol.Random,
        briefDescription: "Euclidean Sequencer",
        description: "Plays notes on Euclidean rhythms, one lane per note, made for the Playfield",
        manualPage: DeviceManualUrls.Euclid,
        separatorBefore: false,
        external: false,
        type: "midi",
        boxName: "EuclidDeviceBox",
        create: ({boxGraph}, hostField, index) => {
            const device = EuclidDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Euclid")
                box.index.setValue(index)
                box.host.refer(hostField)
                box.seed.setValue(Math.floor(Math.random() * 0x7FFF0000))
            })
            EuclidLanes.createLane(boxGraph, device, firstNote(hostField))
            return device
        }
    }

    export const Pitch: EffectFactory = {
        defaultName: "Pitch",
        defaultIcon: IconSymbol.Note,
        briefDescription: "Pitch Transformer",
        description: "Shifts the pitch of incoming notes",
        manualPage: DeviceManualUrls.Pitch,
        separatorBefore: false,
        external: false,
        type: "midi",
        boxName: "PitchDeviceBox",
        create: ({boxGraph}, hostField, index) =>
            PitchDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Pitch")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const Velocity: EffectFactory = {
        defaultName: "Velocity",
        defaultIcon: IconSymbol.Velocity,
        briefDescription: "Velocity Transformer",
        description: "Manipulates the velocity of incoming notes",
        manualPage: DeviceManualUrls.Velocity,
        separatorBefore: false,
        external: false,
        type: "midi",
        boxName: "VelocityDeviceBox",
        create: ({boxGraph}, hostField, index) =>
            VelocityDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Velocity")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const Zeitgeist: EffectFactory = {
        defaultName: "Zeitgeist",
        defaultIcon: IconSymbol.Zeitgeist,
        briefDescription: "Shuffle",
        description: "Distorts space and time",
        manualPage: DeviceManualUrls.Zeitgeist,
        separatorBefore: false,
        external: false,
        type: "midi",
        boxName: "ZeitgeistDeviceBox",
        create: (
            {boxGraph, rootBoxAdapter},
            hostField,
            index
        ): ZeitgeistDeviceBox => {
            const shuffleBox = rootBoxAdapter.groove.box
            return ZeitgeistDeviceBox.create(
                boxGraph,
                UUID.generate(),
                (box) => {
                    box.label.setValue("Zeitgeist")
                    box.groove.refer(shuffleBox)
                    box.index.setValue(index)
                    box.host.refer(hostField)
                }
            )
        }
    }

    export const Spielwerk: EffectFactory = {
        defaultName: "Spielwerk",
        defaultIcon: IconSymbol.Code,
        briefDescription: "Scriptable FX",
        description: "User-scripted MIDI effect processor",
        manualPage: DeviceManualUrls.Spielwerk,
        separatorBefore: false,
        external: false,
        type: "midi",
        boxName: "SpielwerkDeviceBox",
        create: ({boxGraph}, hostField, index) =>
            SpielwerkDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Spielwerk")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const StereoTool: EffectFactory = {
        defaultName: "Stereo Tool",
        defaultIcon: IconSymbol.Stereo,
        briefDescription: "Stereo Imaging",
        description: "Computes a stereo transformation matrix with volume, panning, phase inversion and stereo width.",
        manualPage: DeviceManualUrls.StereoTool,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "StereoToolDeviceBox",
        create: ({boxGraph}, hostField, index): StereoToolDeviceBox =>
            StereoToolDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Stereo Tool")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const Delay: EffectFactory = {
        defaultName: "Delay",
        defaultIcon: IconSymbol.Time,
        briefDescription: "Echo FX",
        description: "Echoes the input signal with time-based repeats",
        manualPage: DeviceManualUrls.Delay,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "DelayDeviceBox",
        create: ({boxGraph}, hostField, index): DelayDeviceBox =>
            DelayDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Delay")
                box.index.setValue(index)
                box.host.refer(hostField)
                box.version.setValue(1)
            })
    }

    export const Convolver: EffectFactory = {
        defaultName: "Convolver",
        defaultIcon: IconSymbol.Convolver,
        briefDescription: "Convolution Reverb",
        description: "Convolution effect: convolves the signal with an impulse-response sample (spaces, springs, cabinets)",
        manualPage: DeviceManualUrls.Convolver,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "ConvolverDeviceBox",
        create: ({boxGraph}, hostField, index): ConvolverDeviceBox =>
            ConvolverDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Convolver")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const DattorroReverb: EffectFactory = {
        defaultName: "Dattorro Reverb",
        defaultIcon: IconSymbol.Dattorro,
        briefDescription: "Reverb",
        description: "Dense algorithmic reverb based on Dattorro's design, capable of infinite decay",
        manualPage: DeviceManualUrls.DattorroReverb,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "DattorroReverbDeviceBox",
        create: ({boxGraph}, hostField, index): DattorroReverbDeviceBox =>
            DattorroReverbDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Dattorro Reverb")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const Maximizer: EffectFactory = {
        defaultName: "Maximizer",
        defaultIcon: IconSymbol.Volume,
        briefDescription: "Brickwall Limiter",
        description: "Brickwall limiter with automatic makeup gain",
        manualPage: DeviceManualUrls.Maximizer,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "MaximizerDeviceBox",
        create: ({boxGraph}, hostField, index): MaximizerDeviceBox =>
            MaximizerDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Maximizer")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const Compressor: EffectFactory = {
        defaultName: "Compressor",
        defaultIcon: IconSymbol.Compressor,
        briefDescription: "Compressor",
        description: "Reduces the dynamic range by attenuating signals above a threshold",
        manualPage: DeviceManualUrls.Compressor,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "CompressorDeviceBox",
        create: ({boxGraph}, hostField, index): CompressorDeviceBox =>
            CompressorDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Compressor")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const Gate: EffectFactory = {
        defaultName: "Gate",
        defaultIcon: IconSymbol.Gate,
        briefDescription: "Noise Gate",
        description: "Attenuates signals below a threshold to reduce noise",
        manualPage: DeviceManualUrls.Gate,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "GateDeviceBox",
        create: ({boxGraph}, hostField, index): GateDeviceBox =>
            GateDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Gate")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const Reverb: EffectFactory = {
        defaultName: "Free Reverb",
        defaultIcon: IconSymbol.Cube,
        briefDescription: "Reverb",
        description: "Simulates space and depth with reflections",
        manualPage: DeviceManualUrls.Reverb,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "ReverbDeviceBox",
        create: ({boxGraph}, hostField, index): ReverbDeviceBox =>
            ReverbDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Reverb")
                box.preDelay.setInitValue(0.001)
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const Tuner: EffectFactory = {
        defaultName: "Tuner",
        defaultIcon: IconSymbol.Note,
        briefDescription: "Pitch Measurement",
        description: "Tune monophonic instruments with target, strobe and pitch-history views",
        manualPage: DeviceManualUrls.Tuner,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "TunerDeviceBox",
        create: ({boxGraph}, hostField, index): TunerDeviceBox =>
            TunerDeviceBox.create(boxGraph, UUID.generate(), box => {
                box.label.setValue("Tuner")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const Autotune: EffectFactory = {
        defaultName: "Autotune",
        defaultIcon: IconSymbol.Note,
        briefDescription: "Pitch Correction",
        description: "Shifts the signal towards the nearest note of a key and scale",
        manualPage: DeviceManualUrls.Autotune,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "AutotuneDeviceBox",
        create: ({boxGraph}, hostField, index): AutotuneDeviceBox =>
            AutotuneDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Autotune")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const Crusher: EffectFactory = {
        defaultName: "Crusher",
        defaultIcon: IconSymbol.Bug,
        briefDescription: "Bit Crusher",
        description: "Degrates the audio signal",
        manualPage: DeviceManualUrls.Crusher,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "CrusherDeviceBox",
        create: ({boxGraph}, hostField, index): CrusherDeviceBox =>
            CrusherDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Crusher")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const Corrode: EffectFactory = {
        defaultName: "Corrode",
        defaultIcon: IconSymbol.Noise,
        briefDescription: "Delay Modulation",
        description: "Erodes the signal by modulating a short delay with filtered noise or a sine",
        manualPage: DeviceManualUrls.Corrode,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "CorrodeDeviceBox",
        create: ({boxGraph}, hostField, index): CorrodeDeviceBox =>
            CorrodeDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Corrode")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const Fold: EffectFactory = {
        defaultName: "Fold",
        defaultIcon: IconSymbol.Fold,
        briefDescription: "Wavefolder",
        description: "Folds the signal back into audio-range",
        manualPage: DeviceManualUrls.Fold,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "FoldDeviceBox",
        create: ({boxGraph}, hostField, index): FoldDeviceBox =>
            FoldDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Fold")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const Waveshaper: EffectFactory = {
        defaultName: "Waveshaper",
        defaultIcon: IconSymbol.Curve,
        briefDescription: "Waveshaper",
        description: "Applies nonlinear waveshaping distortion",
        manualPage: DeviceManualUrls.Waveshaper,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "WaveshaperDeviceBox",
        create: ({boxGraph}, hostField, index): WaveshaperDeviceBox =>
            WaveshaperDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Waveshaper")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const Tidal: EffectFactory = {
        defaultName: "Tidal",
        defaultIcon: IconSymbol.Tidal,
        briefDescription: "Tremolo & Autopan",
        description: "Shape rhythm and space through volume and pan.",
        manualPage: DeviceManualUrls.Tidal,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "TidalDeviceBox",
        create: ({boxGraph}, hostField, index): TidalDeviceBox =>
            TidalDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Tidal")
                box.index.setValue(index)
                box.depth.setValue(0.75)
                box.host.refer(hostField)
            })
    }

    export const Revamp: EffectFactory = {
        defaultName: "Revamp",
        defaultIcon: IconSymbol.EQ,
        briefDescription: "Graphical EQ",
        description: "Shapes the frequency balance of the sound",
        manualPage: DeviceManualUrls.Revamp,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "RevampDeviceBox",
        create: ({boxGraph}, hostField, index): RevampDeviceBox =>
            RevampDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                EffectParameterDefaults.defaultRevampDeviceBox(box)
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const NeuralAmp: EffectFactory = {
        defaultName: "Tone3000",
        defaultIcon: IconSymbol.Tone3000,
        briefDescription: "Amp Modeler",
        description: "Access thousands of amps, pedals, and cabs captured with Neural Amp Modeler.",
        manualPage: DeviceManualUrls.NeuralAmp,
        separatorBefore: false,
        external: true,
        type: "audio",
        boxName: "NeuralAmpDeviceBox",
        create: ({boxGraph}, hostField, index): NeuralAmpDeviceBox =>
            NeuralAmpDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Tone3000")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }
    export const Wclap: EffectFactory = {
        defaultName: "WebCLAP",
        defaultIcon: IconSymbol.WebClap,
        briefDescription: "WebCLAP Plugin",
        description: "Hosts a CLAP plugin compiled to WebAssembly (WebCLAP bundle).",
        manualPage: DeviceManualUrls.Wclap,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "WclapDeviceBox",
        create: ({boxGraph}, hostField, index): WclapDeviceBox =>
            WclapDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("WebCLAP")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const WclapMidi: EffectFactory = {
        defaultName: "WebCLAP",
        defaultIcon: IconSymbol.WebClap,
        briefDescription: "WebCLAP Note Effect",
        description: "Hosts a CLAP note effect compiled to WebAssembly (WebCLAP bundle).",
        manualPage: DeviceManualUrls.Wclap,
        separatorBefore: false,
        external: false,
        type: "midi",
        boxName: "WclapMidiEffectBox",
        create: ({boxGraph}, hostField, index): WclapMidiEffectBox =>
            WclapMidiEffectBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("WebCLAP")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const Vocoder: EffectFactory = {
        defaultName: "Vocoder",
        defaultIcon: IconSymbol.Vocoder,
        briefDescription: "Vocoder",
        description: "Classic analysis/synthesis vocoder with independent carrier and modulator ranges.",
        manualPage: DeviceManualUrls.Vocoder,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "VocoderDeviceBox",
        create: ({boxGraph}, hostField, index): VocoderDeviceBox =>
            VocoderDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Vocoder")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const Werkstatt: EffectFactory = {
        defaultName: "Werkstatt",
        defaultIcon: IconSymbol.Code,
        briefDescription: "Scriptable FX",
        description: "User-scripted DSP processor",
        manualPage: DeviceManualUrls.Werkstatt,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "WerkstattDeviceBox",
        create: ({boxGraph}, hostField, index): WerkstattDeviceBox =>
            WerkstattDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Werkstatt")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const Sink: EffectFactory = {
        defaultName: "Sink",
        defaultIcon: IconSymbol.AudioBus,
        briefDescription: "Route to Bus",
        description: "Routes the signal at this position into an audio bus. Pass sets the level it continues down the chain at.",
        manualPage: DeviceManualUrls.Sink,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "AudioSinkDeviceBox",
        create: ({boxGraph}, hostField, index): AudioSinkDeviceBox =>
            AudioSinkDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Sink")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const Modular: EffectFactory = {
        defaultName: "🔇 Create New Modular Audio Effect (inaudible yet)",
        defaultIcon: IconSymbol.Box,
        briefDescription: "Modular System",
        description: "",
        manualPage: DeviceManualUrls.Modular,
        separatorBefore: true,
        external: false,
        type: "audio",
        boxName: "ModularDeviceBox",
        create: ({boxGraph, rootBox, userEditingManager}, hostField, index): ModularDeviceBox => {
            const moduleSetupBox = ModularBox.create(
                boxGraph,
                UUID.generate(),
                (box) => {
                    box.collection.refer(rootBox.modularSetups)
                    box.label.setValue("Modular")
                }
            )
            const modularInput = ModularAudioInputBox.create(
                boxGraph,
                UUID.generate(),
                (box) => {
                    box.attributes.collection.refer(moduleSetupBox.modules)
                    box.attributes.label.setValue("Modular Input")
                    box.attributes.x.setValue(-256)
                    box.attributes.y.setValue(32)
                }
            )
            const modularOutput = ModularAudioOutputBox.create(
                boxGraph,
                UUID.generate(),
                (box) => {
                    box.attributes.collection.refer(moduleSetupBox.modules)
                    box.attributes.label.setValue("Modular Output")
                    box.attributes.x.setValue(256)
                    box.attributes.y.setValue(32)
                }
            )
            ModuleConnectionBox.create(boxGraph, UUID.generate(), (box) => {
                box.collection.refer(moduleSetupBox.connections)
                box.source.refer(modularInput.output)
                box.target.refer(modularOutput.input)
            })
            userEditingManager.modularSystem.edit(moduleSetupBox.editing)
            return ModularDeviceBox.create(boxGraph, UUID.generate(), (box) => {
                box.label.setValue("Modular")
                box.modularSetup.refer(moduleSetupBox.device)
                box.index.setValue(index)
                box.host.refer(hostField)
            })
        }
    }

    // A parallel FX stack: the user drags effects into its entries, so it starts EMPTY — an empty composite
    // passes its input through untouched, so inserting one never kills the chain.
    export const AudioEffectComposite: EffectFactory = {
        defaultName: "FX Composite",
        defaultIcon: IconSymbol.Stack,
        briefDescription: "Parallel FX stack",
        description: "Runs several effect chains in parallel and mixes them back (dry/wet)",
        manualPage: DeviceManualUrls.AudioEffectComposite,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "AudioEffectCompositeBox",
        create: ({boxGraph}, hostField, index) =>
            AudioEffectCompositeBox.create(boxGraph, UUID.generate(), box => {
                box.label.setValue("FX Composite")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const AudioFxBundler: EffectFactory = {
        defaultName: "FX Bundler",
        defaultIcon: IconSymbol.Chain,
        briefDescription: "Bundles effects",
        description: "Holds a chain of audio effects as one device, with a dry/wet mix and macros",
        manualPage: DeviceManualUrls.FxBundler,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "AudioFxBundlerBox",
        create: ({boxGraph}, hostField, index) =>
            AudioFxBundlerBox.create(boxGraph, UUID.generate(), box => {
                box.label.setValue("FX Bundler")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    export const MidiFxBundler: EffectFactory = {
        defaultName: "FX Bundler",
        defaultIcon: IconSymbol.Chain,
        briefDescription: "Bundles effects",
        description: "Holds a chain of MIDI effects as one device, with macros",
        manualPage: DeviceManualUrls.FxBundler,
        separatorBefore: false,
        external: false,
        type: "midi",
        boxName: "MidiFxBundlerBox",
        create: ({boxGraph}, hostField, index) =>
            MidiFxBundlerBox.create(boxGraph, UUID.generate(), box => {
                box.label.setValue("FX Bundler")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
    }

    // The stereo SPLIT: unlike the plain stack its entries are FIXED — the engine feeds entry 0 the left
    // channel and entry 1 the right, so the two are created here and the UI offers no add / remove.
    export const StereoComposite: EffectFactory = {
        defaultName: "Stereo Split",
        defaultIcon: IconSymbol.StereoSplit,
        briefDescription: "Per-channel split",
        description: "Processes the left and right channels through their own effect chains",
        manualPage: DeviceManualUrls.StereoComposite,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "StereoCompositeBox",
        create: ({boxGraph}, hostField, index) => {
            const composite = StereoCompositeBox.create(boxGraph, UUID.generate(), box => {
                box.label.setValue("Stereo Split")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
            // Entry 0 = left, entry 1 = right: the distributor maps them BY INDEX, so both must exist and
            // keep their order. Their chains start empty, which sums back to the untouched input.
            Arrays.create(entryIndex => AudioEffectCompositeCellBox.create(boxGraph, UUID.generate(), box => {
                box.composite.refer(composite.entries)
                box.index.setValue(entryIndex)
            }), STEREO_ENTRY_COUNT)
            return composite
        }
    }

    export const MidSideComposite: EffectFactory = {
        defaultName: "Mid/Side Split",
        defaultIcon: IconSymbol.MidSideSplit,
        briefDescription: "Mid/side split",
        description: "Processes the mid and the side of the signal through their own effect chains",
        manualPage: DeviceManualUrls.MidSideComposite,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "MidSideCompositeBox",
        create: ({boxGraph}, hostField, index) => {
            const composite = MidSideCompositeBox.create(boxGraph, UUID.generate(), box => {
                box.label.setValue("Mid/Side Split")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
            Arrays.create(entryIndex => AudioEffectCompositeCellBox.create(boxGraph, UUID.generate(), box => {
                box.composite.refer(composite.entries)
                box.index.setValue(entryIndex)
            }), MID_SIDE_ENTRY_COUNT)
            return composite
        }
    }

    export const FrequencySplit: EffectFactory = {
        defaultName: "Frequency Split",
        defaultIcon: IconSymbol.Charts,
        briefDescription: "Multiband split",
        description: "Splits the signal into frequency bands and processes each on its own chain",
        manualPage: DeviceManualUrls.FrequencySplit,
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "FrequencySplitBox",
        create: ({boxGraph}, hostField, index) => {
            const composite = FrequencySplitBox.create(boxGraph, UUID.generate(), box => {
                box.label.setValue("Frequency Split")
                box.index.setValue(index)
                box.host.refer(hostField)
            })
            Arrays.create(entryIndex => AudioEffectCompositeCellBox.create(boxGraph, UUID.generate(), box => {
                box.composite.refer(composite.entries)
                box.index.setValue(entryIndex)
            }), FREQUENCY_SPLIT_ENTRY_COUNT)
            return composite
        }
    }

    export const MidiNamed = {
        MidiFxBundler,   // FX Bundler
        Arpeggio,
        ChordKeys,
        Euclid,
        NoteFilter,
        Pitch,
        ScaleMatrix,
        Spielwerk,
        Velocity,
        WclapMidi,       // WebCLAP
        Zeitgeist
    }

    export const AudioNamed = {
        AudioEffectComposite, // FX Composite
        StereoComposite,      // Stereo Split
        MidSideComposite,     // Mid/Side Split
        FrequencySplit,       // Frequency Split
        AudioFxBundler,       // FX Bundler
        Autotune,
        Compressor,
        Convolver,
        Corrode,
        Crusher,
        DattorroReverb,  // Dattorro Reverb
        Delay,
        Fold,
        Reverb,          // Free Reverb
        Gate,
        Maximizer,
        Revamp,
        StereoTool,      // Stereo Tool
        Tidal,
        Tuner,
        NeuralAmp,       // Tone3000
        Vocoder,
        Waveshaper,
        Wclap,           // WebCLAP
        Werkstatt,
        Sink
    }
    export const MidiList: ReadonlyArray<Readonly<EffectFactory>> =
        Object.values(MidiNamed)
    export const AudioList: ReadonlyArray<Readonly<EffectFactory>> =
        Object.values(AudioNamed)
    export const MergedNamed = {...MidiNamed, ...AudioNamed}
    export type MidiEffectKeys = keyof typeof MidiNamed
    export type AudioEffectKeys = keyof typeof AudioNamed

    export const keyOfBox = (box: Box): Optional<MidiEffectKeys | AudioEffectKeys> =>
        (Object.keys(MergedNamed) as Array<MidiEffectKeys | AudioEffectKeys>)
            .find(key => MergedNamed[key].boxName === box.name)
}
