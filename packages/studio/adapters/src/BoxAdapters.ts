import {PluginAdapters} from "./devices/plugins/PluginAdapters"
import {
    asDefined,
    assert,
    AssertType,
    Class,
    isDefined,
    Option,
    panic,
    SortedSet,
    Subscription,
    Terminable,
    UUID
} from "@opendaw/lib-std"
import {Box, PlaceholderBox, SchemaBox, Update} from "@opendaw/lib-box"
import {
    ArpeggioDeviceBox,
    AudioBusBox,
    ApparatDeviceBox,
    AudioClipBox,
    AudioFileBox,
    AudioPitchStretchBox,
    AudioSignalsmithBox,
    AudioSinkDeviceBox,
    AudioRegionBox,
    AudioTimeStretchBox,
    AudioUnitBox,
    AutotuneDeviceBox,
    TunerDeviceBox,
    AuxSendBox,
    BoxVisitor,
    CompressorDeviceBox,
    ConvolverDeviceBox,
    CrusherDeviceBox,
    CorrodeDeviceBox,
    DattorroReverbDeviceBox,
    DelayDeviceBox,
    DeviceInterfaceKnobBox,
    FoldDeviceBox,
    GateDeviceBox,
    GrooveShuffleBox,
    GrooveFunctionBox,
    GrooveRandomBox,
    GrooveStackBox,
    GrooveOffsetBox,
    GrooveStackEntryBox,
    LfoModulatorBox,
    StepsModulatorBox,
    MacroModulatorBox,
    RandomModulatorBox,
    ModulationBox,
    MarkerBox,
    KeyEventBox,
    ChordEventBox,
    NeonDeviceBox,
    OpenDrumKickDeviceBox,
    OpenDrumPercDeviceBox,
    OpenDrumBellDeviceBox,
    OpenDrumCymbalDeviceBox,
    OpenDrumShakerDeviceBox,
    OpenDrumHatDeviceBox,
    OpenDrumRimDeviceBox,
    OpenDrumTomDeviceBox,
    OpenDrumClapDeviceBox,
    OpenDrumSnareDeviceBox,
    TubularDeviceBox,
    SurgeonDeviceBox,
    MaximizerDeviceBox,
    MasteringDeviceBox,
    MIDIOutputDeviceBox,
    ModularAudioInputBox,
    ModularAudioOutputBox,
    ModularBox,
    ModularDeviceBox,
    ModuleConnectionBox,
    ModuleDelayBox,
    ModuleGainBox,
    ModuleMultiplierBox,
    NanoDeviceBox,
    SamplerDeviceBox,
    SamplerZoneBox,
    SamplerGroupBox,
    SamplerModulationBox,
    NeuralAmpDeviceBox,
    WclapDeviceBox,
    WclapMidiEffectBox,
    WclapInstrumentBox,
    NeuralAmpModelBox,
    NoteClipBox,
    NoteEventBox,
    NoteEventCollectionBox,
    NoteRegionBox,
    NoteFilterDeviceBox,
    ScaleMatrixDeviceBox,
    ChordKeysDeviceBox,
    EuclidDeviceBox,
    PitchDeviceBox,
    AudioEffectCompositeBox,
    AudioFxBundlerBox,
    MidiFxBundlerBox,
    FxBundlerMacroBox,
    FxBundlerMappingBox,
    AudioEffectCompositeCellBox,
    InstrumentCompositeBox,
    InstrumentCompositeCellBox,
    PlayfieldDeviceBox,
    PlayfieldSampleBox,
    StereoCompositeBox,
    FrequencySplitBox,
    MidSideCompositeBox,
    RevampDeviceBox,
    ReverbDeviceBox,
    RootBox,
    SignatureEventBox,
    SoundfontDeviceBox,
    SoundfontFileBox,
    SpielwerkDeviceBox,
    StereoToolDeviceBox,
    TapeDeviceBox,
    TidalDeviceBox,
    TimelineBox,
    TrackBox,
    TransientMarkerBox,
    UnknownAudioEffectDeviceBox,
    UnknownMidiEffectDeviceBox,
    ValueClipBox,
    ValueEventBox,
    ValueEventCollectionBox,
    ValueRegionBox,
    CubedDeviceBox,
    KorpusDeviceBox,
    GuitarDeviceBox,
    VaporisateurDeviceBox,
    VelocityDeviceBox,
    VocoderDeviceBox,
    WarpMarkerBox,
    WaveshaperDeviceBox,
    WerkstattDeviceBox,
    ZeitgeistDeviceBox
} from "@opendaw/studio-boxes"
import {AudioUnitBoxAdapter} from "./audio-unit/AudioUnitBoxAdapter"
import {DelayDeviceBoxAdapter} from "./devices/audio-effects/DelayDeviceBoxAdapter"
import {ReverbDeviceBoxAdapter} from "./devices/audio-effects/ReverbDeviceBoxAdapter"
import {RevampDeviceBoxAdapter} from "./devices/audio-effects/RevampDeviceBoxAdapter"
import {AudioFileBoxAdapter} from "./audio/AudioFileBoxAdapter"
import {AudioRegionBoxAdapter} from "./timeline/region/AudioRegionBoxAdapter"
import {TimelineBoxAdapter} from "./timeline/TimelineBoxAdapter"
import {MarkerBoxAdapter} from "./timeline/MarkerBoxAdapter"
import {KeyEventBoxAdapter} from "./timeline/KeyEventBoxAdapter"
import {ChordEventBoxAdapter} from "./timeline/ChordEventBoxAdapter"
import {ModularAdapter} from "./modular/modular"
import {ModuleDelayAdapter} from "./modular/modules/delay"
import {ModuleMultiplierAdapter} from "./modular/modules/multiplier"
import {ModuleConnectionAdapter} from "./modular/connection"
import {ModularAudioOutputAdapter} from "./modular/modules/audio-output"
import {ModularAudioInputAdapter} from "./modular/modules/audio-input"
import {ModularDeviceBoxAdapter} from "./devices/audio-effects/ModularDeviceBoxAdapter"
import {DeviceInterfaceKnobAdapter} from "./modular/user-interface"
import {ModuleGainAdapter} from "./modular/modules/gain"
import {AudioBusBoxAdapter} from "./audio-unit/AudioBusBoxAdapter"
import {AuxSendBoxAdapter} from "./audio-unit/AuxSendBoxAdapter"
import {RootBoxAdapter} from "./RootBoxAdapter"
import {NoteEventBoxAdapter} from "./timeline/event/NoteEventBoxAdapter"
import {NoteRegionBoxAdapter} from "./timeline/region/NoteRegionBoxAdapter"
import {NoteEventCollectionBoxAdapter} from "./timeline/collection/NoteEventCollectionBoxAdapter"
import {ValueEventBoxAdapter} from "./timeline/event/ValueEventBoxAdapter"
import {ValueRegionBoxAdapter} from "./timeline/region/ValueRegionBoxAdapter"
import {ValueEventCollectionBoxAdapter} from "./timeline/collection/ValueEventCollectionBoxAdapter"
import {NoteClipBoxAdapter} from "./timeline/clip/NoteClipBoxAdapter"
import {AudioClipBoxAdapter} from "./timeline/clip/AudioClipBoxAdapter"
import {ValueClipBoxAdapter} from "./timeline/clip/ValueClipBoxAdapter"
import {TrackBoxAdapter} from "./timeline/TrackBoxAdapter"
import {TapeDeviceBoxAdapter} from "./devices/instruments/TapeDeviceBoxAdapter"
import {VaporisateurDeviceBoxAdapter} from "./devices/instruments/VaporisateurDeviceBoxAdapter"
import {ArpeggioDeviceBoxAdapter} from "./devices/midi-effects/ArpeggioDeviceBoxAdapter"
import {PitchDeviceBoxAdapter} from "./devices/midi-effects/PitchDeviceBoxAdapter"
import {NoteFilterDeviceBoxAdapter} from "./devices/midi-effects/NoteFilterDeviceBoxAdapter"
import {ScaleMatrixDeviceBoxAdapter} from "./devices/midi-effects/ScaleMatrixDeviceBoxAdapter"
import {ChordKeysDeviceBoxAdapter} from "./devices/midi-effects/ChordKeysDeviceBoxAdapter"
import {EuclidDeviceBoxAdapter} from "./devices/midi-effects/EuclidDeviceBoxAdapter"
import {SpielwerkDeviceBoxAdapter} from "./devices/midi-effects/SpielwerkDeviceBoxAdapter"
import {ApparatDeviceBoxAdapter} from "./devices/instruments/ApparatDeviceBoxAdapter"
import {CubedDeviceBoxAdapter} from "./devices/instruments/CubedDeviceBoxAdapter"
import {KorpusDeviceBoxAdapter} from "./devices/instruments/KorpusDeviceBoxAdapter"
import {GuitarDeviceBoxAdapter} from "./devices/instruments/GuitarDeviceBoxAdapter"
import {NeonDeviceBoxAdapter} from "./devices/instruments/NeonDeviceBoxAdapter"
import {OpenDrumKickDeviceBoxAdapter} from "./devices/instruments/OpenDrumKickDeviceBoxAdapter"
import {OpenDrumPercDeviceBoxAdapter} from "./devices/instruments/OpenDrumPercDeviceBoxAdapter"
import {OpenDrumBellDeviceBoxAdapter} from "./devices/instruments/OpenDrumBellDeviceBoxAdapter"
import {OpenDrumCymbalDeviceBoxAdapter} from "./devices/instruments/OpenDrumCymbalDeviceBoxAdapter"
import {OpenDrumShakerDeviceBoxAdapter} from "./devices/instruments/OpenDrumShakerDeviceBoxAdapter"
import {OpenDrumHatDeviceBoxAdapter} from "./devices/instruments/OpenDrumHatDeviceBoxAdapter"
import {OpenDrumRimDeviceBoxAdapter} from "./devices/instruments/OpenDrumRimDeviceBoxAdapter"
import {OpenDrumTomDeviceBoxAdapter} from "./devices/instruments/OpenDrumTomDeviceBoxAdapter"
import {OpenDrumClapDeviceBoxAdapter} from "./devices/instruments/OpenDrumClapDeviceBoxAdapter"
import {OpenDrumSnareDeviceBoxAdapter} from "./devices/instruments/OpenDrumSnareDeviceBoxAdapter"
import {TubularDeviceBoxAdapter} from "./devices/instruments/TubularDeviceBoxAdapter"
import {SurgeonDeviceBoxAdapter} from "./devices/instruments/SurgeonDeviceBoxAdapter"
import {NanoDeviceBoxAdapter} from "./devices/instruments/NanoDeviceBoxAdapter"
import {SamplerDeviceBoxAdapter} from "./devices/instruments/SamplerDeviceBoxAdapter"
import {SamplerZoneBoxAdapter} from "./devices/instruments/Sampler/SamplerZoneBoxAdapter"
import {SamplerGroupBoxAdapter} from "./devices/instruments/Sampler/SamplerGroupBoxAdapter"
import {SamplerModulationBoxAdapter} from "./devices/instruments/Sampler/SamplerModulationBoxAdapter"
import {PlayfieldDeviceBoxAdapter} from "./devices/instruments/PlayfieldDeviceBoxAdapter"
import {InstrumentCompositeBoxAdapter} from "./devices/instruments/InstrumentCompositeBoxAdapter"
import {InstrumentCompositeCellBoxAdapter} from "./devices/instruments/InstrumentComposite/InstrumentCompositeCellBoxAdapter"
import {StereoToolDeviceBoxAdapter} from "./devices/audio-effects/StereoToolDeviceBoxAdapter"
import {AudioSinkDeviceBoxAdapter} from "./devices/audio-effects/AudioSinkDeviceBoxAdapter"
import {PlayfieldSampleBoxAdapter} from "./devices/instruments/Playfield/PlayfieldSampleBoxAdapter"
import {AudioEffectCompositeBoxAdapter} from "./devices/audio-effects/AudioEffectCompositeBoxAdapter"
import {StereoCompositeBoxAdapter} from "./devices/audio-effects/StereoCompositeBoxAdapter"
import {FrequencySplitBoxAdapter} from "./devices/audio-effects/FrequencySplitBoxAdapter"
import {MidSideCompositeBoxAdapter} from "./devices/audio-effects/MidSideCompositeBoxAdapter"
import {AudioEffectCompositeCellBoxAdapter} from "./devices/audio-effects/AudioEffectComposite/AudioEffectCompositeCellBoxAdapter"
import {AudioFxBundlerDeviceBoxAdapter} from "./devices/fx-bundler/AudioFxBundlerDeviceBoxAdapter"
import {MidiFxBundlerDeviceBoxAdapter} from "./devices/fx-bundler/MidiFxBundlerDeviceBoxAdapter"
import {FxBundlerMacroBoxAdapter} from "./devices/fx-bundler/FxBundlerMacroBoxAdapter"
import {FxBundlerMappingBoxAdapter} from "./devices/fx-bundler/FxBundlerMappingBoxAdapter"
import {BoxAdaptersContext} from "./BoxAdaptersContext"
import {BoxAdapter} from "./BoxAdapter"
import {ZeitgeistDeviceBoxAdapter} from "./devices/midi-effects/ZeitgeistDeviceBoxAdapter"
import {GrooveShuffleBoxAdapter} from "./grooves/GrooveShuffleBoxAdapter"
import {GrooveFunctionBoxAdapter} from "./grooves/GrooveFunctionBoxAdapter"
import {GrooveRandomBoxAdapter} from "./grooves/GrooveRandomBoxAdapter"
import {GrooveStackBoxAdapter} from "./grooves/GrooveStackBoxAdapter"
import {GrooveOffsetBoxAdapter} from "./grooves/GrooveOffsetBoxAdapter"
import {GrooveStackEntryBoxAdapter} from "./grooves/GrooveStackEntryBoxAdapter"
import {LfoModulatorBoxAdapter} from "./modulation/LfoModulatorBoxAdapter"
import {StepsModulatorBoxAdapter} from "./modulation/StepsModulatorBoxAdapter"
import {MacroModulatorBoxAdapter} from "./modulation/MacroModulatorBoxAdapter"
import {RandomModulatorBoxAdapter} from "./modulation/RandomModulatorBoxAdapter"
import {ModulationBoxAdapter} from "./modulation/ModulationBoxAdapter"
import {UnknownAudioEffectDeviceBoxAdapter} from "./devices/audio-effects/UnknownAudioEffectDeviceBoxAdapter"
import {UnknownMidiEffectDeviceBoxAdapter} from "./devices/midi-effects/UnknownMidiEffectDeviceBoxAdapter"
import {SoundfontDeviceBoxAdapter} from "./devices/instruments/SoundfontDeviceBoxAdapter"
import {SoundfontFileBoxAdapter} from "./soundfont/SoundfontFileBoxAdapter"
import {MaximizerDeviceBoxAdapter} from "./devices/audio-effects/MaximizerDeviceBoxAdapter"
import {MasteringDeviceBoxAdapter} from "./devices/audio-effects/MasteringDeviceBoxAdapter"
import {CompressorDeviceBoxAdapter} from "./devices/audio-effects/CompressorDeviceBoxAdapter"
import {GateDeviceBoxAdapter} from "./devices/audio-effects/GateDeviceBoxAdapter"
import {AutotuneDeviceBoxAdapter} from "./devices/audio-effects/AutotuneDeviceBoxAdapter"
import {CrusherDeviceBoxAdapter} from "./devices/audio-effects/CrusherDeviceBoxAdapter"
import {CorrodeDeviceBoxAdapter} from "./devices/audio-effects/CorrodeDeviceBoxAdapter"
import {FoldDeviceBoxAdapter} from "./devices/audio-effects/FoldDeviceBoxAdapter"
import {MIDIOutputDeviceBoxAdapter} from "./devices/instruments/MIDIOutputDeviceBoxAdapter"
import {VelocityDeviceBoxAdapter} from "./devices/midi-effects/VelocityDeviceBoxAdapter"
import {TidalDeviceBoxAdapter} from "./devices/audio-effects/TidalDeviceBoxAdapter"
import {TunerDeviceBoxAdapter} from "./devices/audio-effects/TunerDeviceBoxAdapter"
import {VocoderDeviceBoxAdapter} from "./devices/audio-effects/VocoderDeviceBoxAdapter"
import {ConvolverDeviceBoxAdapter} from "./devices/audio-effects/ConvolverDeviceBoxAdapter"
import {DattorroReverbDeviceBoxAdapter} from "./devices/audio-effects/DattorroReverbDeviceBoxAdapter"
import {NeuralAmpDeviceBoxAdapter} from "./devices/audio-effects/NeuralAmpDeviceBoxAdapter"
import {WclapDeviceBoxAdapter} from "./devices/audio-effects/WclapDeviceBoxAdapter"
import {WclapMidiEffectBoxAdapter} from "./devices/midi-effects/WclapMidiEffectBoxAdapter"
import {WclapInstrumentBoxAdapter} from "./devices/instruments/WclapInstrumentBoxAdapter"
import {WaveshaperDeviceBoxAdapter} from "./devices/audio-effects/WaveshaperDeviceBoxAdapter"
import {WerkstattDeviceBoxAdapter} from "./devices/audio-effects/WerkstattDeviceBoxAdapter"
import {NeuralAmpModelBoxAdapter} from "./nam/NeuralAmpModelBoxAdapter"
import {AudioPitchStretchBoxAdapter} from "./audio/AudioPitchStretchBoxAdapter"
import {AudioSignalsmithBoxAdapter} from "./audio/AudioSignalsmithBoxAdapter"
import {TransientMarkerBoxAdapter} from "./audio/TransientMarkerBoxAdapter"
import {WarpMarkerBoxAdapter} from "./audio/WarpMarkerBoxAdapter"
import {AudioTimeStretchBoxAdapter} from "./audio/AudioTimeStretchBoxAdapter"
import {SignatureEventBoxAdapter} from "./timeline/SignatureEventBoxAdapter"

export class BoxAdapters implements Terminable {
    readonly #context: BoxAdaptersContext
    readonly #adapters: SortedSet<UUID.Bytes, BoxAdapter>
    readonly #deleted: Set<Box>

    #terminable: Subscription

    constructor(context: BoxAdaptersContext) {
        this.#context = context
        this.#adapters = UUID.newSet<BoxAdapter>(adapter => adapter.uuid)
        this.#deleted = new Set<Box>()

        this.#terminable = this.#context.boxGraph.subscribeToAllUpdates({
            onUpdate: (update: Update) => {
                if (update.type === "delete") {
                    const adapter = this.#adapters.getOrNull(update.uuid)
                    if (isDefined(adapter)) {
                        this.#deleted.add(adapter.box)
                        this.#adapters.removeByValue(adapter).terminate()
                    }
                }
            }
        })
    }

    terminate(): void {
        this.#adapters.values().forEach(adapter => adapter.terminate())
        this.#adapters.clear()
        this.#terminable.terminate()
    }

    adapterFor<BOX extends Box, T extends BoxAdapter>(box: BOX, checkType: Class<T> | AssertType<T>): T {
        if (this.#deleted.has(box)) {
            return panic(`Cannot resolve adapter for already deleted box: ${box}`)
        }
        let adapter = this.#adapters.getOrNull(box.address.uuid)
        if (adapter === null) {
            adapter = this.#create(box)
            const added = this.#adapters.add(adapter)
            assert(added, `Could not add adapter for ${box}`)
        }
        if (typeof checkType === "function") {
            return Object.hasOwn(checkType, "prototype")
                ? adapter instanceof checkType ? adapter as T : panic(`${adapter} is not instance of ${checkType}`)
                : (checkType as AssertType<T>)(adapter) ? adapter as T : panic(`${adapter} did not pass custom type guard`)
        }
        return panic("Unknown checkType method")
    }

    optAdapter(box: Box): Option<BoxAdapter> {return this.#adapters.opt(box.address.uuid)}

    #create(unknownBox: Box): BoxAdapter {
        return asDefined(unknownBox.accept<BoxVisitor<BoxAdapter>>({
            visitArpeggioDeviceBox: (box: ArpeggioDeviceBox) => new ArpeggioDeviceBoxAdapter(this.#context, box),
            visitAudioBusBox: (box: AudioBusBox): BoxAdapter => new AudioBusBoxAdapter(this.#context, box),
            visitAudioClipBox: (box: AudioClipBox) => new AudioClipBoxAdapter(this.#context, box),
            visitAudioFileBox: (box: AudioFileBox) => new AudioFileBoxAdapter(this.#context, box),
            visitAudioTimeStretchBox: (box: AudioTimeStretchBox) => new AudioTimeStretchBoxAdapter(this.#context, box),
            visitAudioPitchStretchBox: (box: AudioPitchStretchBox) => new AudioPitchStretchBoxAdapter(this.#context, box),
            visitAudioSignalsmithBox: (box: AudioSignalsmithBox) => new AudioSignalsmithBoxAdapter(this.#context, box),
            visitTransientMarkerBox: (box: TransientMarkerBox) => new TransientMarkerBoxAdapter(box),
            visitWarpMarkerBox: (box: WarpMarkerBox) => new WarpMarkerBoxAdapter(this.#context, box),
            visitApparatDeviceBox: (box: ApparatDeviceBox) => new ApparatDeviceBoxAdapter(this.#context, box),
            visitCubedDeviceBox: (box: CubedDeviceBox) => new CubedDeviceBoxAdapter(this.#context, box),
            visitKorpusDeviceBox: (box: KorpusDeviceBox) => new KorpusDeviceBoxAdapter(this.#context, box),
            visitGuitarDeviceBox: (box: GuitarDeviceBox) => new GuitarDeviceBoxAdapter(this.#context, box),
            visitAudioRegionBox: (box: AudioRegionBox) => new AudioRegionBoxAdapter(this.#context, box),
            visitAudioUnitBox: (box: AudioUnitBox) => new AudioUnitBoxAdapter(this.#context, box),
            visitAuxSendBox: (box: AuxSendBox): BoxAdapter => new AuxSendBoxAdapter(this.#context, box),
            visitMaximizerDeviceBox: (box: MaximizerDeviceBox) => new MaximizerDeviceBoxAdapter(this.#context, box),
            visitMasteringDeviceBox: (box: MasteringDeviceBox) => new MasteringDeviceBoxAdapter(this.#context, box),
            visitCompressorDeviceBox: (box: CompressorDeviceBox) => new CompressorDeviceBoxAdapter(this.#context, box),
            visitGateDeviceBox: (box: GateDeviceBox) => new GateDeviceBoxAdapter(this.#context, box),
            visitAutotuneDeviceBox: (box: AutotuneDeviceBox) => new AutotuneDeviceBoxAdapter(this.#context, box),
            visitTunerDeviceBox: (box: TunerDeviceBox) => new TunerDeviceBoxAdapter(this.#context, box),
            visitCrusherDeviceBox: (box: CrusherDeviceBox) => new CrusherDeviceBoxAdapter(this.#context, box),
            visitCorrodeDeviceBox: (box: CorrodeDeviceBox) => new CorrodeDeviceBoxAdapter(this.#context, box),
            visitConvolverDeviceBox: (box: ConvolverDeviceBox) => new ConvolverDeviceBoxAdapter(this.#context, box),
            visitDattorroReverbDeviceBox: (box: DattorroReverbDeviceBox) => new DattorroReverbDeviceBoxAdapter(this.#context, box),
            visitDelayDeviceBox: (box: DelayDeviceBox) => new DelayDeviceBoxAdapter(this.#context, box),
            visitDeviceInterfaceKnobBox: (box: DeviceInterfaceKnobBox) => new DeviceInterfaceKnobAdapter(this.#context, box),
            visitTidalDeviceBox: (box: TidalDeviceBox) => new TidalDeviceBoxAdapter(this.#context, box),
            visitFoldDeviceBox: (box: FoldDeviceBox) => new FoldDeviceBoxAdapter(this.#context, box),
            visitGrooveShuffleBox: (box: GrooveShuffleBox) => new GrooveShuffleBoxAdapter(this.#context, box),
            visitGrooveFunctionBox: (box: GrooveFunctionBox) => new GrooveFunctionBoxAdapter(this.#context, box),
            visitGrooveRandomBox: (box: GrooveRandomBox) => new GrooveRandomBoxAdapter(this.#context, box),
            visitGrooveOffsetBox: (box: GrooveOffsetBox) => new GrooveOffsetBoxAdapter(this.#context, box),
            visitGrooveStackBox: (box: GrooveStackBox) => new GrooveStackBoxAdapter(this.#context, box),
            visitGrooveStackEntryBox: (box: GrooveStackEntryBox) => new GrooveStackEntryBoxAdapter(this.#context, box),
            visitLfoModulatorBox: (box: LfoModulatorBox) => new LfoModulatorBoxAdapter(this.#context, box),
            visitStepsModulatorBox: (box: StepsModulatorBox) => new StepsModulatorBoxAdapter(this.#context, box),
            visitMacroModulatorBox: (box: MacroModulatorBox) => new MacroModulatorBoxAdapter(this.#context, box),
            visitRandomModulatorBox: (box: RandomModulatorBox) => new RandomModulatorBoxAdapter(this.#context, box),
            visitModulationBox: (box: ModulationBox) => new ModulationBoxAdapter(this.#context, box),
            visitMarkerBox: (box: MarkerBox) => new MarkerBoxAdapter(this.#context, box),
            visitKeyEventBox: (box: KeyEventBox) => new KeyEventBoxAdapter(this.#context, box),
            visitChordEventBox: (box: ChordEventBox) => new ChordEventBoxAdapter(this.#context, box),
            visitSignatureEventBox: (box: SignatureEventBox) => new SignatureEventBoxAdapter(this.#context, box),
            visitMIDIOutputDeviceBox: (box: MIDIOutputDeviceBox) => new MIDIOutputDeviceBoxAdapter(this.#context, box),
            visitModularAudioInputBox: (box: ModularAudioInputBox) => new ModularAudioInputAdapter(this.#context, box),
            visitModularAudioOutputBox: (box: ModularAudioOutputBox) => new ModularAudioOutputAdapter(this.#context, box),
            visitModularBox: (box: ModularBox) => new ModularAdapter(this.#context, box),
            visitModularDeviceBox: (box: ModularDeviceBox) => new ModularDeviceBoxAdapter(this.#context, box),
            visitModuleConnectionBox: (box: ModuleConnectionBox) => new ModuleConnectionAdapter(this.#context, box),
            visitModuleDelayBox: (box: ModuleDelayBox) => new ModuleDelayAdapter(this.#context, box),
            visitModuleGainBox: (box: ModuleGainBox) => new ModuleGainAdapter(this.#context, box),
            visitModuleMultiplierBox: (box: ModuleMultiplierBox) => new ModuleMultiplierAdapter(this.#context, box),
            visitNeonDeviceBox: (box: NeonDeviceBox) => new NeonDeviceBoxAdapter(this.#context, box),
            visitOpenDrumKickDeviceBox: (box: OpenDrumKickDeviceBox) => new OpenDrumKickDeviceBoxAdapter(this.#context, box),
            visitOpenDrumPercDeviceBox: (box: OpenDrumPercDeviceBox) =>
                new OpenDrumPercDeviceBoxAdapter(this.#context, box),
            visitOpenDrumBellDeviceBox: (box: OpenDrumBellDeviceBox) =>
                new OpenDrumBellDeviceBoxAdapter(this.#context, box),
            visitOpenDrumCymbalDeviceBox: (box: OpenDrumCymbalDeviceBox) =>
                new OpenDrumCymbalDeviceBoxAdapter(this.#context, box),
            visitOpenDrumShakerDeviceBox: (box: OpenDrumShakerDeviceBox) =>
                new OpenDrumShakerDeviceBoxAdapter(this.#context, box),
            visitOpenDrumHatDeviceBox: (box: OpenDrumHatDeviceBox) =>
                new OpenDrumHatDeviceBoxAdapter(this.#context, box),
            visitOpenDrumRimDeviceBox: (box: OpenDrumRimDeviceBox) =>
                new OpenDrumRimDeviceBoxAdapter(this.#context, box),
            visitOpenDrumTomDeviceBox: (box: OpenDrumTomDeviceBox) =>
                new OpenDrumTomDeviceBoxAdapter(this.#context, box),
            visitOpenDrumClapDeviceBox: (box: OpenDrumClapDeviceBox) =>
                new OpenDrumClapDeviceBoxAdapter(this.#context, box),
            visitOpenDrumSnareDeviceBox: (box: OpenDrumSnareDeviceBox) =>
                new OpenDrumSnareDeviceBoxAdapter(this.#context, box),
            visitTubularDeviceBox: (box: TubularDeviceBox) => new TubularDeviceBoxAdapter(this.#context, box),
            visitSurgeonDeviceBox: (box: SurgeonDeviceBox) => new SurgeonDeviceBoxAdapter(this.#context, box),
            visitNanoDeviceBox: (box: NanoDeviceBox) => new NanoDeviceBoxAdapter(this.#context, box),
            visitSamplerDeviceBox: (box: SamplerDeviceBox) => new SamplerDeviceBoxAdapter(this.#context, box),
            visitSamplerZoneBox: (box: SamplerZoneBox) => new SamplerZoneBoxAdapter(this.#context, box),
            visitSamplerGroupBox: (box: SamplerGroupBox) => new SamplerGroupBoxAdapter(this.#context, box),
            visitSamplerModulationBox: (box: SamplerModulationBox) => new SamplerModulationBoxAdapter(this.#context, box),
            visitNeuralAmpDeviceBox: (box: NeuralAmpDeviceBox) => new NeuralAmpDeviceBoxAdapter(this.#context, box),
            visitWclapDeviceBox: (box: WclapDeviceBox) => new WclapDeviceBoxAdapter(this.#context, box),
            visitWclapMidiEffectBox: (box: WclapMidiEffectBox) => new WclapMidiEffectBoxAdapter(this.#context, box),
            visitWclapInstrumentBox: (box: WclapInstrumentBox) => new WclapInstrumentBoxAdapter(this.#context, box),
            visitNeuralAmpModelBox: (box: NeuralAmpModelBox) => new NeuralAmpModelBoxAdapter(this.#context, box),
            visitNoteClipBox: (box: NoteClipBox) => new NoteClipBoxAdapter(this.#context, box),
            visitNoteEventBox: (box: NoteEventBox) => new NoteEventBoxAdapter(this.#context, box),
            visitNoteEventCollectionBox: (box: NoteEventCollectionBox): BoxAdapter => new NoteEventCollectionBoxAdapter(this.#context, box),
            visitNoteRegionBox: (box: NoteRegionBox) => new NoteRegionBoxAdapter(this.#context, box),
            visitPitchDeviceBox: (box: PitchDeviceBox) => new PitchDeviceBoxAdapter(this.#context, box),
            visitNoteFilterDeviceBox: (box: NoteFilterDeviceBox) => new NoteFilterDeviceBoxAdapter(this.#context, box),
            visitScaleMatrixDeviceBox: (box: ScaleMatrixDeviceBox) => new ScaleMatrixDeviceBoxAdapter(this.#context, box),
            visitChordKeysDeviceBox: (box: ChordKeysDeviceBox) => new ChordKeysDeviceBoxAdapter(this.#context, box),
            visitEuclidDeviceBox: (box: EuclidDeviceBox) => new EuclidDeviceBoxAdapter(this.#context, box),
            visitPlayfieldDeviceBox: (box: PlayfieldDeviceBox) => new PlayfieldDeviceBoxAdapter(this.#context, box),
            visitInstrumentCompositeBox: (box: InstrumentCompositeBox) => new InstrumentCompositeBoxAdapter(this.#context, box),
            visitInstrumentCompositeCellBox: (box: InstrumentCompositeCellBox) => new InstrumentCompositeCellBoxAdapter(this.#context, box),
            visitPlayfieldSampleBox: (box: PlayfieldSampleBox) => new PlayfieldSampleBoxAdapter(this.#context, box),
            visitAudioEffectCompositeBox: (box: AudioEffectCompositeBox) => new AudioEffectCompositeBoxAdapter(this.#context, box),
            visitAudioEffectCompositeCellBox: (box: AudioEffectCompositeCellBox) => new AudioEffectCompositeCellBoxAdapter(this.#context, box),
            visitAudioFxBundlerBox: (box: AudioFxBundlerBox) => new AudioFxBundlerDeviceBoxAdapter(this.#context, box),
            visitMidiFxBundlerBox: (box: MidiFxBundlerBox) => new MidiFxBundlerDeviceBoxAdapter(this.#context, box),
            visitFxBundlerMacroBox: (box: FxBundlerMacroBox) => new FxBundlerMacroBoxAdapter(this.#context, box),
            visitFxBundlerMappingBox: (box: FxBundlerMappingBox) => new FxBundlerMappingBoxAdapter(this.#context, box),
            visitStereoCompositeBox: (box: StereoCompositeBox) => new StereoCompositeBoxAdapter(this.#context, box),
            visitFrequencySplitBox: (box: FrequencySplitBox) => new FrequencySplitBoxAdapter(this.#context, box),
            visitMidSideCompositeBox: (box: MidSideCompositeBox) => new MidSideCompositeBoxAdapter(this.#context, box),
            visitRevampDeviceBox: (box: RevampDeviceBox) => new RevampDeviceBoxAdapter(this.#context, box),
            visitReverbDeviceBox: (box: ReverbDeviceBox) => new ReverbDeviceBoxAdapter(this.#context, box),
            visitRootBox: (box: RootBox): BoxAdapter => new RootBoxAdapter(this.#context, box),
            visitSoundfontDeviceBox: (box: SoundfontDeviceBox) => new SoundfontDeviceBoxAdapter(this.#context, box),
            visitSoundfontFileBox: (box: SoundfontFileBox) => new SoundfontFileBoxAdapter(this.#context, box),
            visitSpielwerkDeviceBox: (box: SpielwerkDeviceBox) => new SpielwerkDeviceBoxAdapter(this.#context, box),
            visitStereoToolDeviceBox: (box: StereoToolDeviceBox) => new StereoToolDeviceBoxAdapter(this.#context, box),
            visitAudioSinkDeviceBox: (box: AudioSinkDeviceBox) => new AudioSinkDeviceBoxAdapter(this.#context, box),
            visitTapeDeviceBox: (box: TapeDeviceBox) => new TapeDeviceBoxAdapter(this.#context, box),
            visitTimelineBox: (box: TimelineBox) => new TimelineBoxAdapter(this.#context, box),
            visitTrackBox: (box: TrackBox) => new TrackBoxAdapter(this.#context, box),
            visitUnknownAudioEffectDeviceBox: (box: UnknownAudioEffectDeviceBox) => new UnknownAudioEffectDeviceBoxAdapter(this.#context, box),
            visitUnknownMidiEffectDeviceBox: (box: UnknownMidiEffectDeviceBox) => new UnknownMidiEffectDeviceBoxAdapter(this.#context, box),
            visitValueClipBox: (box: ValueClipBox) => new ValueClipBoxAdapter(this.#context, box),
            visitValueEventBox: (box: ValueEventBox) => new ValueEventBoxAdapter(this.#context, box),
            visitValueEventCollectionBox: (box: ValueEventCollectionBox): BoxAdapter => new ValueEventCollectionBoxAdapter(this.#context, box),
            visitValueRegionBox: (box: ValueRegionBox) => new ValueRegionBoxAdapter(this.#context, box),
            visitVaporisateurDeviceBox: (box: VaporisateurDeviceBox) => new VaporisateurDeviceBoxAdapter(this.#context, box),
            visitVocoderDeviceBox: (box: VocoderDeviceBox) => new VocoderDeviceBoxAdapter(this.#context, box),
            visitWaveshaperDeviceBox: (box: WaveshaperDeviceBox) => new WaveshaperDeviceBoxAdapter(this.#context, box),
            visitWerkstattDeviceBox: (box: WerkstattDeviceBox) => new WerkstattDeviceBoxAdapter(this.#context, box),
            visitPlaceholderBox: (box: PlaceholderBox) => PluginAdapters.create(this.#context, box),
            visitSchemaBox: (box: SchemaBox) => PluginAdapters.create(this.#context, box),
            visitVelocityDeviceBox: (box: VelocityDeviceBox) => new VelocityDeviceBoxAdapter(this.#context, box),
            visitZeitgeistDeviceBox: (box: ZeitgeistDeviceBox) => new ZeitgeistDeviceBoxAdapter(this.#context, box)
        }), `Could not find factory for ${unknownBox}`)
    }
}