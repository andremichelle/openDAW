import {Arrays, asInstanceOf, int, isInstanceOf, Optional, UUID} from "@opendaw/lib-std"
import {Box, EffectDeviceSchemaBox, Field, Int32Field, PointerField, SchemaBox, SchemaRegistry} from "@opendaw/lib-box"
import {
    ArpeggioDeviceBox,
    AudioUnitBox,
    PlayfieldDeviceBox,
    AudioEffectCompositeBox,
    AudioEffectCompositeCellBox,
    AudioFxBundlerBox,
    MidiFxBundlerBox,
    DelayDeviceBox,
    FrequencySplitBox,
    MidSideCompositeBox,
    ModularAudioInputBox,
    ModularAudioOutputBox,
    ModularBox,
    ModularDeviceBox,
    ModuleConnectionBox,
    NeuralAmpDeviceBox,
    WclapDeviceBox,
    WclapMidiEffectBox,
    RevampDeviceBox,
    StereoCompositeBox,
    AudioSinkDeviceBox,
    SpielwerkDeviceBox,
    WerkstattDeviceBox,
    ZeitgeistDeviceBox
} from "@opendaw/studio-boxes"
import {IconSymbol} from "@opendaw/studio-enums"
import {DeviceManualUrls, PlayfieldPads, PluginCatalogue, PluginDevices} from "@opendaw/studio-adapters"
import {EffectFactory} from "./EffectFactory"
import {EffectParameterDefaults} from "./EffectParameterDefaults"

export namespace EffectFactories {
    // the engine's distributor maps the fixed entries by index
    const STEREO_ENTRY_COUNT = 2
    const MID_SIDE_ENTRY_COUNT = 2
    const FREQUENCY_SPLIT_ENTRY_COUNT = 4

    export const Arpeggio: EffectFactory = {
        ...PluginCatalogue.factoryOf("Arpeggio"),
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
        ...PluginCatalogue.factoryOf("NoteFilter"),
        separatorBefore: false,
        external: false,
        type: "midi",
        boxName: "NoteFilterDeviceBox",
        create: ({boxGraph, rootBoxAdapter}, hostField, index): EffectDeviceSchemaBox =>
            PluginDevices.createStockEffect(boxGraph, "NoteFilterDeviceBox", hostField, index, "Filter", {groove: rootBoxAdapter.groove.box})
    }

    export const ScaleMatrix: EffectFactory = {
        ...PluginCatalogue.factoryOf("ScaleMatrix"),
        separatorBefore: false,
        external: false,
        type: "midi",
        boxName: "ScaleMatrixDeviceBox",
        create: ({boxGraph, rootBoxAdapter}, hostField, index): EffectDeviceSchemaBox =>
            PluginDevices.createStockEffect(boxGraph, "ScaleMatrixDeviceBox", hostField, index, "Scale Matrix", {groove: rootBoxAdapter.groove.box})
    }

    export const ChordKeys: EffectFactory = {
        ...PluginCatalogue.factoryOf("ChordKeys"),
        separatorBefore: false,
        external: false,
        type: "midi",
        boxName: "ChordKeysDeviceBox",
        create: ({boxGraph, rootBoxAdapter}, hostField, index): EffectDeviceSchemaBox =>
            PluginDevices.createStockEffect(boxGraph, "ChordKeysDeviceBox", hostField, index, "Chord Keys", {groove: rootBoxAdapter.groove.box})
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
        ...PluginCatalogue.factoryOf("Euclid"),
        separatorBefore: false,
        external: false,
        type: "midi",
        boxName: "EuclidDeviceBox",
        create: ({boxGraph, rootBoxAdapter}, hostField, index): EffectDeviceSchemaBox => {
            const device = PluginDevices.createStockEffect(boxGraph, "EuclidDeviceBox", hostField, index, "Euclid", {groove: rootBoxAdapter.groove.box})
            // a new Euclid starts with one lane playing the unit's first pad
            SchemaRegistry.create(boxGraph, "EuclidLaneBox", UUID.generate(), box => {
                const lane = asInstanceOf(box, SchemaBox)
                asInstanceOf(lane.field("device").unwrap("device"), PointerField).refer(device.field("lanes").unwrap("lanes"))
                asInstanceOf(lane.field("note").unwrap("note"), Int32Field).setValue(firstNote(hostField))
            })
            return device
        }
    }

    export const Pitch: EffectFactory = {
        ...PluginCatalogue.factoryOf("Pitch"),
        separatorBefore: false,
        external: false,
        type: "midi",
        boxName: "PitchDeviceBox",
        create: ({boxGraph, rootBoxAdapter}, hostField, index): EffectDeviceSchemaBox =>
            PluginDevices.createStockEffect(boxGraph, "PitchDeviceBox", hostField, index, "Pitch", {groove: rootBoxAdapter.groove.box})
    }

    export const Velocity: EffectFactory = {
        ...PluginCatalogue.factoryOf("Velocity"),
        separatorBefore: false,
        external: false,
        type: "midi",
        boxName: "VelocityDeviceBox",
        create: ({boxGraph, rootBoxAdapter}, hostField, index): EffectDeviceSchemaBox =>
            PluginDevices.createStockEffect(boxGraph, "VelocityDeviceBox", hostField, index, "Velocity", {groove: rootBoxAdapter.groove.box})
    }

    export const Zeitgeist: EffectFactory = {
        ...PluginCatalogue.factoryOf("Zeitgeist"),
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
        ...PluginCatalogue.factoryOf("Spielwerk"),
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
        ...PluginCatalogue.factoryOf("StereoTool"),
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "StereoToolDeviceBox",
        create: ({boxGraph, rootBoxAdapter}, hostField, index): EffectDeviceSchemaBox =>
            PluginDevices.createStockEffect(boxGraph, "StereoToolDeviceBox", hostField, index, "Stereo Tool", {groove: rootBoxAdapter.groove.box})
    }

    export const Delay: EffectFactory = {
        ...PluginCatalogue.factoryOf("Delay"),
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
        ...PluginCatalogue.factoryOf("Convolver"),
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "ConvolverDeviceBox",
        create: ({boxGraph, rootBoxAdapter}, hostField, index): EffectDeviceSchemaBox =>
            PluginDevices.createStockEffect(boxGraph, "ConvolverDeviceBox", hostField, index, "Convolver", {groove: rootBoxAdapter.groove.box})
    }

    export const DattorroReverb: EffectFactory = {
        ...PluginCatalogue.factoryOf("DattorroReverb"),
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "DattorroReverbDeviceBox",
        create: ({boxGraph, rootBoxAdapter}, hostField, index): EffectDeviceSchemaBox =>
            PluginDevices.createStockEffect(boxGraph, "DattorroReverbDeviceBox", hostField, index, "Dattorro Reverb", {groove: rootBoxAdapter.groove.box})
    }

    export const Maximizer: EffectFactory = {
        ...PluginCatalogue.factoryOf("Maximizer"),
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "MaximizerDeviceBox",
        create: ({boxGraph, rootBoxAdapter}, hostField, index): EffectDeviceSchemaBox =>
            PluginDevices.createStockEffect(boxGraph, "MaximizerDeviceBox", hostField, index, "Maximizer", {groove: rootBoxAdapter.groove.box})
    }

    export const Compressor: EffectFactory = {
        ...PluginCatalogue.factoryOf("Compressor"),
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "CompressorDeviceBox",
        create: ({boxGraph, rootBoxAdapter}, hostField, index): EffectDeviceSchemaBox =>
            PluginDevices.createStockEffect(boxGraph, "CompressorDeviceBox", hostField, index, "Compressor", {groove: rootBoxAdapter.groove.box})
    }

    export const Gate: EffectFactory = {
        ...PluginCatalogue.factoryOf("Gate"),
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "GateDeviceBox",
        create: ({boxGraph, rootBoxAdapter}, hostField, index): EffectDeviceSchemaBox =>
            PluginDevices.createStockEffect(boxGraph, "GateDeviceBox", hostField, index, "Gate", {groove: rootBoxAdapter.groove.box})
    }

    export const Reverb: EffectFactory = {
        ...PluginCatalogue.factoryOf("Reverb"),
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "ReverbDeviceBox",
        create: ({boxGraph, rootBoxAdapter}, hostField, index): EffectDeviceSchemaBox =>
            PluginDevices.createStockEffect(boxGraph, "ReverbDeviceBox", hostField, index, "Reverb", {groove: rootBoxAdapter.groove.box})
    }

    export const Tuner: EffectFactory = {
        ...PluginCatalogue.factoryOf("Tuner"),
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "TunerDeviceBox",
        create: ({boxGraph, rootBoxAdapter}, hostField, index): EffectDeviceSchemaBox =>
            PluginDevices.createStockEffect(boxGraph, "TunerDeviceBox", hostField, index, "Tuner", {groove: rootBoxAdapter.groove.box})
    }

    export const Autotune: EffectFactory = {
        ...PluginCatalogue.factoryOf("Autotune"),
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "AutotuneDeviceBox",
        create: ({boxGraph, rootBoxAdapter}, hostField, index): EffectDeviceSchemaBox =>
            PluginDevices.createStockEffect(boxGraph, "AutotuneDeviceBox", hostField, index, "Autotune", {groove: rootBoxAdapter.groove.box})
    }

    export const Crusher: EffectFactory = {
        ...PluginCatalogue.factoryOf("Crusher"),
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "CrusherDeviceBox",
        create: ({boxGraph, rootBoxAdapter}, hostField, index): EffectDeviceSchemaBox =>
            PluginDevices.createStockEffect(boxGraph, "CrusherDeviceBox", hostField, index, "Crusher", {groove: rootBoxAdapter.groove.box})
    }

    export const Corrode: EffectFactory = {
        ...PluginCatalogue.factoryOf("Corrode"),
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "CorrodeDeviceBox",
        create: ({boxGraph, rootBoxAdapter}, hostField, index): EffectDeviceSchemaBox =>
            PluginDevices.createStockEffect(boxGraph, "CorrodeDeviceBox", hostField, index, "Corrode", {groove: rootBoxAdapter.groove.box})
    }

    export const Fold: EffectFactory = {
        ...PluginCatalogue.factoryOf("Fold"),
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "FoldDeviceBox",
        create: ({boxGraph, rootBoxAdapter}, hostField, index): EffectDeviceSchemaBox =>
            PluginDevices.createStockEffect(boxGraph, "FoldDeviceBox", hostField, index, "Fold", {groove: rootBoxAdapter.groove.box})
    }

    export const Waveshaper: EffectFactory = {
        ...PluginCatalogue.factoryOf("Waveshaper"),
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "WaveshaperDeviceBox",
        create: ({boxGraph, rootBoxAdapter}, hostField, index): EffectDeviceSchemaBox =>
            PluginDevices.createStockEffect(boxGraph, "WaveshaperDeviceBox", hostField, index, "Waveshaper", {groove: rootBoxAdapter.groove.box})
    }

    export const Tidal: EffectFactory = {
        ...PluginCatalogue.factoryOf("Tidal"),
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "TidalDeviceBox",
        create: ({boxGraph, rootBoxAdapter}, hostField, index): EffectDeviceSchemaBox =>
            PluginDevices.createStockEffect(boxGraph, "TidalDeviceBox", hostField, index, "Tidal", {groove: rootBoxAdapter.groove.box})
    }

    export const Revamp: EffectFactory = {
        ...PluginCatalogue.factoryOf("Revamp"),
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
        ...PluginCatalogue.factoryOf("NeuralAmp"),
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
        ...PluginCatalogue.factoryOf("Vocoder"),
        separatorBefore: false,
        external: false,
        type: "audio",
        boxName: "VocoderDeviceBox",
        create: ({boxGraph, rootBoxAdapter}, hostField, index): EffectDeviceSchemaBox =>
            PluginDevices.createStockEffect(boxGraph, "VocoderDeviceBox", hostField, index, "Vocoder", {groove: rootBoxAdapter.groove.box})
    }

    export const Werkstatt: EffectFactory = {
        ...PluginCatalogue.factoryOf("Werkstatt"),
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
