import {PlaceholderDeviceEditor} from "@/ui/devices/PlaceholderDeviceEditor.tsx"
import {PluginDeviceEditor} from "@/ui/devices/PluginDeviceEditor.tsx"
import {createElement, JsxValue} from "@opendaw/lib-jsx"
import {
    ApparatDeviceBox,
    ArpeggioDeviceBox,
    AudioBusBox,
    AudioEffectCompositeBox,
    AudioFxBundlerBox,
    MidiFxBundlerBox,
    AudioSinkDeviceBox,
    AutotuneDeviceBox,
    FrequencySplitBox,
    StereoCompositeBox,
    MidSideCompositeBox,
    BoxVisitor,
    CompressorDeviceBox,
    CrusherDeviceBox,
    CorrodeDeviceBox,
    ConvolverDeviceBox,
    DattorroReverbDeviceBox,
    DelayDeviceBox,
    FoldDeviceBox,
    GateDeviceBox,
    MaximizerDeviceBox,
    MIDIOutputDeviceBox,
    ModularDeviceBox,
    NanoDeviceBox,
    SamplerDeviceBox,
    NeuralAmpDeviceBox,
    WclapDeviceBox,
    WclapInstrumentBox,
    WclapMidiEffectBox,
    NoteFilterDeviceBox,
    ScaleMatrixDeviceBox,
    ChordKeysDeviceBox,
    EuclidDeviceBox,
    PitchDeviceBox,
    InstrumentCompositeBox,
    PlayfieldDeviceBox,
    PlayfieldSampleBox,
    RevampDeviceBox,
    ReverbDeviceBox,
    SoundfontDeviceBox,
    SpielwerkDeviceBox,
    StereoToolDeviceBox,
    TapeDeviceBox,
    TidalDeviceBox,
    TunerDeviceBox,
    UnknownAudioEffectDeviceBox,
    UnknownMidiEffectDeviceBox,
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
    CubedDeviceBox,
    KorpusDeviceBox,
    GuitarDeviceBox,
    VaporisateurDeviceBox,
    VelocityDeviceBox,
    VocoderDeviceBox,
    WaveshaperDeviceBox,
    WerkstattDeviceBox,
    ZeitgeistDeviceBox
} from "@opendaw/studio-boxes"
import {ArpeggioDeviceEditor} from "@/ui/devices/midi-effects/ArpeggioDeviceEditor.tsx"
import {AudioEffectCompositeDeviceEditor} from "@/ui/devices/audio-effects/AudioEffectCompositeDeviceEditor"
import {FxBundlerDeviceEditor} from "@/ui/devices/fx-bundler/FxBundlerDeviceEditor"
import {FrequencySplitDeviceEditor} from "@/ui/devices/audio-effects/FrequencySplit/FrequencySplitDeviceEditor"
import {EffectFactories as CoreEffectFactories} from "@opendaw/studio-core"
import {
    ApparatDeviceBoxAdapter,
    ArpeggioDeviceBoxAdapter,
    AudioBusBoxAdapter,
    AudioEffectCompositeBoxAdapter,
    AudioFxBundlerDeviceBoxAdapter,
    MidiFxBundlerDeviceBoxAdapter,
    AudioSinkDeviceBoxAdapter,
    AutotuneDeviceBoxAdapter,
    FrequencySplitBoxAdapter,
    StereoCompositeBoxAdapter,
    MidSideCompositeBoxAdapter,
    CompressorDeviceBoxAdapter,
    CrusherDeviceBoxAdapter,
    CorrodeDeviceBoxAdapter,
    ConvolverDeviceBoxAdapter,
    DattorroReverbDeviceBoxAdapter,
    DelayDeviceBoxAdapter,
    DeviceHost,
    FoldDeviceBoxAdapter,
    GateDeviceBoxAdapter,
    MaximizerDeviceBoxAdapter,
    MIDIOutputDeviceBoxAdapter,
    ModularDeviceBoxAdapter,
    NanoDeviceBoxAdapter,
    SamplerDeviceBoxAdapter,
    NeuralAmpDeviceBoxAdapter,
    WclapDeviceBoxAdapter,
    WclapInstrumentBoxAdapter,
    WclapMidiEffectBoxAdapter,
    NoteFilterDeviceBoxAdapter,
    ScaleMatrixDeviceBoxAdapter,
    ChordKeysDeviceBoxAdapter,
    EuclidDeviceBoxAdapter,
    PitchDeviceBoxAdapter,
    InstrumentCompositeBoxAdapter,
    PlayfieldDeviceBoxAdapter,
    PlayfieldSampleBoxAdapter,
    RevampDeviceBoxAdapter,
    ReverbDeviceBoxAdapter,
    SoundfontDeviceBoxAdapter,
    SpielwerkDeviceBoxAdapter,
    StereoToolDeviceBoxAdapter,
    TapeDeviceBoxAdapter,
    TidalDeviceBoxAdapter,
    TunerDeviceBoxAdapter,
    UnknownAudioEffectDeviceBoxAdapter,
    UnknownMidiEffectDeviceBoxAdapter,
    NeonDeviceBoxAdapter,
    OpenDrumKickDeviceBoxAdapter,
    OpenDrumPercDeviceBoxAdapter,
    OpenDrumBellDeviceBoxAdapter,
    OpenDrumCymbalDeviceBoxAdapter,
    OpenDrumShakerDeviceBoxAdapter,
    OpenDrumHatDeviceBoxAdapter,
    OpenDrumRimDeviceBoxAdapter,
    OpenDrumTomDeviceBoxAdapter,
    OpenDrumClapDeviceBoxAdapter,
    OpenDrumSnareDeviceBoxAdapter,
    TubularDeviceBoxAdapter,
    SurgeonDeviceBoxAdapter,
    CubedDeviceBoxAdapter,
    KorpusDeviceBoxAdapter,
    GuitarDeviceBoxAdapter,
    VaporisateurDeviceBoxAdapter,
    VelocityDeviceBoxAdapter,
    VocoderDeviceBoxAdapter,
    WaveshaperDeviceBoxAdapter,
    WerkstattDeviceBoxAdapter,
    ZeitgeistDeviceBoxAdapter
} from "@opendaw/studio-adapters"
import {DelayDeviceEditor} from "@/ui/devices/audio-effects/DelayDeviceEditor.tsx"
import {ReverbDeviceEditor} from "@/ui/devices/audio-effects/ReverbDeviceEditor.tsx"
import {RevampDeviceEditor} from "@/ui/devices/audio-effects/RevampDeviceEditor.tsx"
import {ModularDeviceEditor} from "@/ui/devices/audio-effects/ModularDeviceEditor.tsx"
import {asDefined, Lifecycle} from "@opendaw/lib-std"
import {Box, PlaceholderBox, SchemaBox} from "@opendaw/lib-box"
import {PitchDeviceEditor} from "./midi-effects/PitchDeviceEditor"
import {NoteFilterDeviceEditor} from "./midi-effects/NoteFilterDeviceEditor"
import {ScaleMatrixDeviceEditor} from "./midi-effects/ScaleMatrixDeviceEditor"
import {ChordKeysDeviceEditor} from "./midi-effects/ChordKeysDeviceEditor"
import {EuclidDeviceEditor} from "./midi-effects/EuclidDeviceEditor"
import {TapeDeviceEditor} from "@/ui/devices/instruments/TapeDeviceEditor.tsx"
import {VaporisateurDeviceEditor} from "@/ui/devices/instruments/VaporisateurDeviceEditor.tsx"
import {CubedDeviceEditor} from "@/ui/devices/instruments/CubedDeviceEditor.tsx"
import {KorpusDeviceEditor} from "@/ui/devices/instruments/KorpusDeviceEditor.tsx"
import {GuitarDeviceEditor} from "@/ui/devices/instruments/GuitarDeviceEditor.tsx"
import {NeonDeviceEditor} from "@/ui/devices/instruments/NeonDeviceEditor.tsx"
import {OpenDrumKickDeviceEditor} from "@/ui/devices/instruments/OpenDrumKickDeviceEditor"
import {OpenDrumPercDeviceEditor} from "@/ui/devices/instruments/OpenDrumPercDeviceEditor"
import {OpenDrumBellDeviceEditor} from "@/ui/devices/instruments/OpenDrumBellDeviceEditor"
import {OpenDrumCymbalDeviceEditor} from "@/ui/devices/instruments/OpenDrumCymbalDeviceEditor"
import {OpenDrumShakerDeviceEditor} from "@/ui/devices/instruments/OpenDrumShakerDeviceEditor"
import {OpenDrumHatDeviceEditor} from "@/ui/devices/instruments/OpenDrumHatDeviceEditor"
import {OpenDrumRimDeviceEditor} from "@/ui/devices/instruments/OpenDrumRimDeviceEditor"
import {OpenDrumTomDeviceEditor} from "@/ui/devices/instruments/OpenDrumTomDeviceEditor"
import {OpenDrumClapDeviceEditor} from "@/ui/devices/instruments/OpenDrumClapDeviceEditor"
import {OpenDrumSnareDeviceEditor} from "@/ui/devices/instruments/OpenDrumSnareDeviceEditor"
import {TubularDeviceEditor} from "@/ui/devices/instruments/TubularDeviceEditor.tsx"
import {SurgeonDeviceEditor} from "@/ui/devices/instruments/SurgeonDeviceEditor.tsx"
import {AudioBusEditor} from "@/ui/devices/AudioBusEditor.tsx"
import {ApparatDeviceEditor} from "./instruments/ApparatDeviceEditor"
import {NanoDeviceEditor} from "./instruments/NanoDeviceEditor"
import {SamplerDeviceEditor} from "./instruments/SamplerDeviceEditor"
import {PlayfieldDeviceEditor} from "./instruments/PlayfieldDeviceEditor"
import {InstrumentCompositeDeviceEditor} from "./instruments/InstrumentCompositeDeviceEditor"
import {StereoToolDeviceEditor} from "./audio-effects/StereoToolDeviceEditor"
import {AudioSinkDeviceEditor} from "./audio-effects/AudioSinkDeviceEditor"
import {PlayfieldSampleEditor} from "./instruments/PlayfieldSampleEditor"
import {ZeitgeistDeviceEditor} from "@/ui/devices/midi-effects/ZeitgeistDeviceEditor"
import {UnknownEffectDeviceEditor} from "@/ui/devices/UnknownEffectDeviceEditor"
import {StudioService} from "@/service/StudioService"
import {SoundfontDeviceEditor} from "@/ui/devices/instruments/SoundfontDeviceEditor"
import {MaximizerDeviceEditor} from "@/ui/devices/audio-effects/MaximizerDeviceEditor"
import {CompressorDeviceEditor} from "@/ui/devices/audio-effects/CompressorDeviceEditor"
import {GateDeviceEditor} from "@/ui/devices/audio-effects/GateDeviceEditor"
import {AutotuneDeviceEditor} from "@/ui/devices/audio-effects/AutotuneDeviceEditor"
import {CrusherDeviceEditor} from "@/ui/devices/audio-effects/CrusherDeviceEditor"
import {CorrodeDeviceEditor} from "@/ui/devices/audio-effects/CorrodeDeviceEditor"
import {FoldDeviceEditor} from "@/ui/devices/audio-effects/FoldDeviceEditor"
import {MIDIOutputDeviceEditor} from "@/ui/devices/instruments/MIDIOutputDeviceEditor"
import {VelocityDeviceEditor} from "@/ui/devices/midi-effects/VelocityDeviceEditor"
import {TidalDeviceEditor} from "@/ui/devices/audio-effects/TidalDeviceEditor"
import {TunerDeviceEditor} from "@/ui/devices/audio-effects/TunerDeviceEditor"
import {ConvolverDeviceEditor} from "@/ui/devices/audio-effects/ConvolverDeviceEditor"
import {DattorroReverbDeviceEditor} from "@/ui/devices/audio-effects/DattorroReverbDeviceEditor"
import {NeuralAmpDeviceEditor} from "@/ui/devices/audio-effects/NeuralAmpDeviceEditor"
import {WclapDeviceEditor} from "@/ui/devices/audio-effects/WclapDeviceEditor"
import {VocoderDeviceEditor} from "@/ui/devices/audio-effects/VocoderDeviceEditor"
import {WaveshaperDeviceEditor} from "@/ui/devices/audio-effects/WaveshaperDeviceEditor"
import {SpielwerkDeviceEditor} from "@/ui/devices/midi-effects/SpielwerkDeviceEditor"
import {WerkstattDeviceEditor} from "@/ui/devices/audio-effects/WerkstattDeviceEditor"

export namespace DeviceEditorFactory {
    export const toMidiEffectDeviceEditor = (service: StudioService, lifecycle: Lifecycle, box: Box, deviceHost: DeviceHost) =>
        asDefined(box.accept<BoxVisitor<JsxValue>>({
            visitPlaceholderBox: (box: PlaceholderBox) => (
                <PlaceholderDeviceEditor lifecycle={lifecycle} service={service} box={box} deviceHost={deviceHost}/>
            ),
            visitSchemaBox: (box: SchemaBox) => (
                <PluginDeviceEditor lifecycle={lifecycle} service={service} box={box} deviceHost={deviceHost}/>
            ),
            visitUnknownMidiEffectDeviceBox: (box: UnknownMidiEffectDeviceBox) => (
                <UnknownEffectDeviceEditor lifecycle={lifecycle}
                                           service={service}
                                           adapter={service.project.boxAdapters
                                               .adapterFor(box, UnknownMidiEffectDeviceBoxAdapter)}
                                           deviceHost={deviceHost}/>
            ),
            visitArpeggioDeviceBox: (box: ArpeggioDeviceBox) => (
                <ArpeggioDeviceEditor lifecycle={lifecycle}
                                      service={service}
                                      adapter={service.project.boxAdapters.adapterFor(box, ArpeggioDeviceBoxAdapter)}
                                      deviceHost={deviceHost}/>
            ),
            visitPitchDeviceBox: (box: PitchDeviceBox) => (
                <PitchDeviceEditor lifecycle={lifecycle}
                                   service={service}
                                   adapter={service.project.boxAdapters.adapterFor(box, PitchDeviceBoxAdapter)}
                                   deviceHost={deviceHost}/>
            ),
            visitNoteFilterDeviceBox: (box: NoteFilterDeviceBox) => (
                <NoteFilterDeviceEditor lifecycle={lifecycle}
                                        service={service}
                                        adapter={service.project.boxAdapters.adapterFor(box, NoteFilterDeviceBoxAdapter)}
                                        deviceHost={deviceHost}/>
            ),
            visitScaleMatrixDeviceBox: (box: ScaleMatrixDeviceBox) => (
                <ScaleMatrixDeviceEditor lifecycle={lifecycle}
                                         service={service}
                                         adapter={service.project.boxAdapters.adapterFor(box, ScaleMatrixDeviceBoxAdapter)}
                                         deviceHost={deviceHost}/>
            ),
            visitChordKeysDeviceBox: (box: ChordKeysDeviceBox) => (
                <ChordKeysDeviceEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, ChordKeysDeviceBoxAdapter)}
                                       deviceHost={deviceHost}/>
            ),
            visitEuclidDeviceBox: (box: EuclidDeviceBox) => (
                <EuclidDeviceEditor lifecycle={lifecycle}
                                    service={service}
                                    adapter={service.project.boxAdapters.adapterFor(box, EuclidDeviceBoxAdapter)}
                                    deviceHost={deviceHost}/>
            ),
            visitVelocityDeviceBox: (box: VelocityDeviceBox) => (
                <VelocityDeviceEditor lifecycle={lifecycle}
                                      service={service}
                                      adapter={service.project.boxAdapters.adapterFor(box, VelocityDeviceBoxAdapter)}
                                      deviceHost={deviceHost}/>
            ),
            visitWclapMidiEffectBox: (box: WclapMidiEffectBox) => (
                <WclapDeviceEditor lifecycle={lifecycle}
                                   service={service}
                                   adapter={service.project.boxAdapters.adapterFor(box, WclapMidiEffectBoxAdapter)}
                                   deviceHost={deviceHost}/>
            ),
            visitMidiFxBundlerBox: (box: MidiFxBundlerBox) => (
                <FxBundlerDeviceEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, MidiFxBundlerDeviceBoxAdapter)}
                                       deviceHost={deviceHost}
                                       icon={CoreEffectFactories.MidiNamed.MidiFxBundler.defaultIcon}/>
            ),
            visitZeitgeistDeviceBox: (box: ZeitgeistDeviceBox) => (
                <ZeitgeistDeviceEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, ZeitgeistDeviceBoxAdapter)}
                                       deviceHost={deviceHost}/>
            ),
            visitSpielwerkDeviceBox: (box: SpielwerkDeviceBox) => (
                <SpielwerkDeviceEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, SpielwerkDeviceBoxAdapter)}
                                       deviceHost={deviceHost}/>
            )
        }), `No MidiEffectDeviceEditor found for ${box}`)

    export const toInstrumentDeviceEditor = (service: StudioService,
                                             lifecycle: Lifecycle,
                                             box: Box,
                                             deviceHost: DeviceHost) =>
        asDefined(box.accept<BoxVisitor<JsxValue>>({
            visitPlaceholderBox: (box: PlaceholderBox) => (
                <PlaceholderDeviceEditor lifecycle={lifecycle} service={service} box={box} deviceHost={deviceHost}/>
            ),
            visitSchemaBox: (box: SchemaBox) => (
                <PluginDeviceEditor lifecycle={lifecycle} service={service} box={box} deviceHost={deviceHost}/>
            ),
            visitApparatDeviceBox: (box: ApparatDeviceBox): JsxValue => (
                <ApparatDeviceEditor lifecycle={lifecycle}
                                     service={service}
                                     adapter={service.project.boxAdapters.adapterFor(box, ApparatDeviceBoxAdapter)}
                                     deviceHost={deviceHost}/>
            ),
            visitTapeDeviceBox: (box: TapeDeviceBox): JsxValue => (
                <TapeDeviceEditor lifecycle={lifecycle}
                                  service={service}
                                  adapter={service.project.boxAdapters.adapterFor(box, TapeDeviceBoxAdapter)}
                                  deviceHost={deviceHost}/>
            ),
            visitCubedDeviceBox: (box: CubedDeviceBox): JsxValue => (
                <CubedDeviceEditor lifecycle={lifecycle}
                                   service={service}
                                   adapter={service.project.boxAdapters.adapterFor(box, CubedDeviceBoxAdapter)}
                                   deviceHost={deviceHost}/>
            ),
            visitKorpusDeviceBox: (box: KorpusDeviceBox): JsxValue => (
                <KorpusDeviceEditor lifecycle={lifecycle}
                                    service={service}
                                    adapter={service.project.boxAdapters.adapterFor(box, KorpusDeviceBoxAdapter)}
                                    deviceHost={deviceHost}/>
            ),
            visitGuitarDeviceBox: (box: GuitarDeviceBox): JsxValue => (
                <GuitarDeviceEditor lifecycle={lifecycle}
                                    service={service}
                                    adapter={service.project.boxAdapters.adapterFor(box, GuitarDeviceBoxAdapter)}
                                    deviceHost={deviceHost}/>
            ),
            visitVaporisateurDeviceBox: (box: VaporisateurDeviceBox): JsxValue => (
                <VaporisateurDeviceEditor lifecycle={lifecycle}
                                          service={service}
                                          adapter={service.project.boxAdapters.adapterFor(box, VaporisateurDeviceBoxAdapter)}
                                          deviceHost={deviceHost}/>
            ),
            visitNeonDeviceBox: (box: NeonDeviceBox): JsxValue => (
                <NeonDeviceEditor lifecycle={lifecycle}
                                     service={service}
                                     adapter={service.project.boxAdapters.adapterFor(box, NeonDeviceBoxAdapter)}
                                     deviceHost={deviceHost}/>
            ),
            visitOpenDrumKickDeviceBox: (box: OpenDrumKickDeviceBox): JsxValue => (
                <OpenDrumKickDeviceEditor lifecycle={lifecycle}
                                          service={service}
                                          adapter={service.project.boxAdapters.adapterFor(box, OpenDrumKickDeviceBoxAdapter)}
                                          deviceHost={deviceHost}/>
            ),
            visitOpenDrumPercDeviceBox: (box: OpenDrumPercDeviceBox): JsxValue => (
                <OpenDrumPercDeviceEditor lifecycle={lifecycle}
                                          service={service}
                                          adapter={service.project.boxAdapters.adapterFor(box, OpenDrumPercDeviceBoxAdapter)}
                                          deviceHost={deviceHost}/>
            ),
            visitOpenDrumBellDeviceBox: (box: OpenDrumBellDeviceBox): JsxValue => (
                <OpenDrumBellDeviceEditor lifecycle={lifecycle}
                                          service={service}
                                          adapter={service.project.boxAdapters.adapterFor(box, OpenDrumBellDeviceBoxAdapter)}
                                          deviceHost={deviceHost}/>
            ),
            visitOpenDrumCymbalDeviceBox: (box: OpenDrumCymbalDeviceBox): JsxValue => (
                <OpenDrumCymbalDeviceEditor lifecycle={lifecycle}
                                            service={service}
                                            adapter={service.project.boxAdapters.adapterFor(box, OpenDrumCymbalDeviceBoxAdapter)}
                                            deviceHost={deviceHost}/>
            ),
            visitOpenDrumShakerDeviceBox: (box: OpenDrumShakerDeviceBox): JsxValue => (
                <OpenDrumShakerDeviceEditor lifecycle={lifecycle}
                                            service={service}
                                            adapter={service.project.boxAdapters.adapterFor(box, OpenDrumShakerDeviceBoxAdapter)}
                                            deviceHost={deviceHost}/>
            ),
            visitOpenDrumHatDeviceBox: (box: OpenDrumHatDeviceBox): JsxValue => (
                <OpenDrumHatDeviceEditor lifecycle={lifecycle}
                                         service={service}
                                         adapter={service.project.boxAdapters.adapterFor(box, OpenDrumHatDeviceBoxAdapter)}
                                         deviceHost={deviceHost}/>
            ),
            visitOpenDrumRimDeviceBox: (box: OpenDrumRimDeviceBox): JsxValue => (
                <OpenDrumRimDeviceEditor lifecycle={lifecycle}
                                         service={service}
                                         adapter={service.project.boxAdapters.adapterFor(box, OpenDrumRimDeviceBoxAdapter)}
                                         deviceHost={deviceHost}/>
            ),
            visitOpenDrumTomDeviceBox: (box: OpenDrumTomDeviceBox): JsxValue => (
                <OpenDrumTomDeviceEditor lifecycle={lifecycle}
                                         service={service}
                                         adapter={service.project.boxAdapters.adapterFor(box, OpenDrumTomDeviceBoxAdapter)}
                                         deviceHost={deviceHost}/>
            ),
            visitOpenDrumClapDeviceBox: (box: OpenDrumClapDeviceBox): JsxValue => (
                <OpenDrumClapDeviceEditor lifecycle={lifecycle}
                                          service={service}
                                          adapter={service.project.boxAdapters.adapterFor(box, OpenDrumClapDeviceBoxAdapter)}
                                          deviceHost={deviceHost}/>
            ),
            visitOpenDrumSnareDeviceBox: (box: OpenDrumSnareDeviceBox): JsxValue => (
                <OpenDrumSnareDeviceEditor lifecycle={lifecycle}
                                           service={service}
                                           adapter={service.project.boxAdapters.adapterFor(box, OpenDrumSnareDeviceBoxAdapter)}
                                           deviceHost={deviceHost}/>
            ),
            visitWclapInstrumentBox: (box: WclapInstrumentBox): JsxValue => (
                <WclapDeviceEditor lifecycle={lifecycle}
                                   service={service}
                                   adapter={service.project.boxAdapters.adapterFor(box, WclapInstrumentBoxAdapter)}
                                   deviceHost={deviceHost}/>
            ),
            visitTubularDeviceBox: (box: TubularDeviceBox): JsxValue => (
                <TubularDeviceEditor lifecycle={lifecycle}
                                     service={service}
                                     adapter={service.project.boxAdapters.adapterFor(box, TubularDeviceBoxAdapter)}
                                     deviceHost={deviceHost}/>
            ),
            visitSurgeonDeviceBox: (box: SurgeonDeviceBox): JsxValue => (
                <SurgeonDeviceEditor lifecycle={lifecycle}
                                     service={service}
                                     adapter={service.project.boxAdapters.adapterFor(box, SurgeonDeviceBoxAdapter)}
                                     deviceHost={deviceHost}/>
            ),
            visitMIDIOutputDeviceBox: (box: MIDIOutputDeviceBox): JsxValue => (
                <MIDIOutputDeviceEditor lifecycle={lifecycle}
                                        service={service}
                                        adapter={service.project.boxAdapters.adapterFor(box, MIDIOutputDeviceBoxAdapter)}
                                        deviceHost={deviceHost}/>
            ),
            visitSoundfontDeviceBox: (box: SoundfontDeviceBox): JsxValue => (
                <SoundfontDeviceEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, SoundfontDeviceBoxAdapter)}
                                       deviceHost={deviceHost}/>
            ),
            visitSamplerDeviceBox: (box: SamplerDeviceBox): JsxValue => (
                <SamplerDeviceEditor lifecycle={lifecycle}
                                     service={service}
                                     adapter={service.project.boxAdapters.adapterFor(box, SamplerDeviceBoxAdapter)}
                                     deviceHost={deviceHost}/>
            ),
            visitNanoDeviceBox: (box: NanoDeviceBox): JsxValue => (
                <NanoDeviceEditor lifecycle={lifecycle}
                                  service={service}
                                  adapter={service.project.boxAdapters.adapterFor(box, NanoDeviceBoxAdapter)}
                                  deviceHost={deviceHost}/>
            ),
            visitInstrumentCompositeBox: (box: InstrumentCompositeBox): JsxValue => (
                <InstrumentCompositeDeviceEditor lifecycle={lifecycle}
                                                 service={service}
                                                 adapter={service.project.boxAdapters.adapterFor(box, InstrumentCompositeBoxAdapter)}
                                                 deviceHost={deviceHost}/>
            ),
            visitPlayfieldDeviceBox: (box: PlayfieldDeviceBox): JsxValue => (
                <PlayfieldDeviceEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, PlayfieldDeviceBoxAdapter)}
                                       deviceHost={deviceHost}/>
            ),
            visitPlayfieldSampleBox: (box: PlayfieldSampleBox): JsxValue => (
                <PlayfieldSampleEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, PlayfieldSampleBoxAdapter)}
                                       deviceHost={deviceHost}/>
            ),
            visitAudioBusBox: (box: AudioBusBox): JsxValue => (
                <AudioBusEditor lifecycle={lifecycle}
                                service={service}
                                adapter={service.project.boxAdapters.adapterFor(box, AudioBusBoxAdapter)}/>
            )
        }), `No MidiEffectDeviceEditor found for ${box}`)

    export const toAudioEffectDeviceEditor = (service: StudioService, lifecycle: Lifecycle, box: Box, deviceHost: DeviceHost) =>
        asDefined(box.accept<BoxVisitor<JsxValue>>({
            visitPlaceholderBox: (box: PlaceholderBox) => (
                <PlaceholderDeviceEditor lifecycle={lifecycle} service={service} box={box} deviceHost={deviceHost}/>
            ),
            visitSchemaBox: (box: SchemaBox) => (
                <PluginDeviceEditor lifecycle={lifecycle} service={service} box={box} deviceHost={deviceHost}/>
            ),
            visitUnknownAudioEffectDeviceBox: (box: UnknownAudioEffectDeviceBox) => (
                <UnknownEffectDeviceEditor lifecycle={lifecycle}
                                           service={service}
                                           adapter={service.project.boxAdapters
                                               .adapterFor(box, UnknownAudioEffectDeviceBoxAdapter)}
                                           deviceHost={deviceHost}/>
            ),
            visitAudioFxBundlerBox: (box: AudioFxBundlerBox) => (
                <FxBundlerDeviceEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, AudioFxBundlerDeviceBoxAdapter)}
                                       deviceHost={deviceHost}
                                       icon={CoreEffectFactories.AudioNamed.AudioFxBundler.defaultIcon}/>
            ),
            visitAudioEffectCompositeBox: (box: AudioEffectCompositeBox) => (
                <AudioEffectCompositeDeviceEditor lifecycle={lifecycle}
                                                  service={service}
                                                  adapter={service.project.boxAdapters
                                                      .adapterFor(box, AudioEffectCompositeBoxAdapter)}
                                                  deviceHost={deviceHost}
                                                  icon={CoreEffectFactories.AudioNamed.AudioEffectComposite.defaultIcon}/>
            ),
            visitStereoCompositeBox: (box: StereoCompositeBox) => (
                <AudioEffectCompositeDeviceEditor lifecycle={lifecycle}
                                                  service={service}
                                                  adapter={service.project.boxAdapters
                                                      .adapterFor(box, StereoCompositeBoxAdapter)}
                                                  deviceHost={deviceHost}
                                                  icon={CoreEffectFactories.AudioNamed.StereoComposite.defaultIcon}/>
            ),
            visitMidSideCompositeBox: (box: MidSideCompositeBox) => (
                <AudioEffectCompositeDeviceEditor lifecycle={lifecycle}
                                                  service={service}
                                                  adapter={service.project.boxAdapters
                                                      .adapterFor(box, MidSideCompositeBoxAdapter)}
                                                  deviceHost={deviceHost}
                                                  icon={CoreEffectFactories.AudioNamed.MidSideComposite.defaultIcon}/>
            ),
            visitFrequencySplitBox: (box: FrequencySplitBox) => (
                <FrequencySplitDeviceEditor lifecycle={lifecycle}
                                            service={service}
                                            adapter={service.project.boxAdapters
                                                .adapterFor(box, FrequencySplitBoxAdapter)}
                                            deviceHost={deviceHost}/>
            ),
            visitStereoToolDeviceBox: (box: StereoToolDeviceBox) => (
                <StereoToolDeviceEditor lifecycle={lifecycle}
                                        service={service}
                                        adapter={service.project.boxAdapters.adapterFor(box, StereoToolDeviceBoxAdapter)}
                                        deviceHost={deviceHost}/>
            ),
            visitAudioSinkDeviceBox: (box: AudioSinkDeviceBox) => (
                <AudioSinkDeviceEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, AudioSinkDeviceBoxAdapter)}
                                       deviceHost={deviceHost}/>
            ),
            visitMaximizerDeviceBox: (box: MaximizerDeviceBox) => (
                <MaximizerDeviceEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, MaximizerDeviceBoxAdapter)}
                                       deviceHost={deviceHost}/>
            ),
            visitDelayDeviceBox: (box: DelayDeviceBox) => (
                <DelayDeviceEditor lifecycle={lifecycle}
                                   service={service}
                                   adapter={service.project.boxAdapters.adapterFor(box, DelayDeviceBoxAdapter)}
                                   deviceHost={deviceHost}/>
            ),
            visitConvolverDeviceBox: (box: ConvolverDeviceBox) => (
                <ConvolverDeviceEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, ConvolverDeviceBoxAdapter)}
                                       deviceHost={deviceHost}/>
            ),
            visitDattorroReverbDeviceBox: (box: DattorroReverbDeviceBox) => (
                <DattorroReverbDeviceEditor lifecycle={lifecycle}
                                            service={service}
                                            adapter={service.project.boxAdapters.adapterFor(box, DattorroReverbDeviceBoxAdapter)}
                                            deviceHost={deviceHost}/>
            ),
            visitTidalDeviceBox: (box: TidalDeviceBox) => (
                <TidalDeviceEditor lifecycle={lifecycle}
                                   service={service}
                                   adapter={service.project.boxAdapters.adapterFor(box, TidalDeviceBoxAdapter)}
                                   deviceHost={deviceHost}/>
            ),
            visitTunerDeviceBox: (box: TunerDeviceBox) => (
                <TunerDeviceEditor lifecycle={lifecycle} service={service}
                                   adapter={service.project.boxAdapters.adapterFor(box, TunerDeviceBoxAdapter)}
                                   deviceHost={deviceHost}/>
            ),
            visitAutotuneDeviceBox: (box: AutotuneDeviceBox) => (
                <AutotuneDeviceEditor lifecycle={lifecycle}
                                      service={service}
                                      adapter={service.project.boxAdapters.adapterFor(box, AutotuneDeviceBoxAdapter)}
                                      deviceHost={deviceHost}/>
            ),
            visitCrusherDeviceBox: (box: CrusherDeviceBox) => (
                <CrusherDeviceEditor lifecycle={lifecycle}
                                     service={service}
                                     adapter={service.project.boxAdapters.adapterFor(box, CrusherDeviceBoxAdapter)}
                                     deviceHost={deviceHost}/>
            ),
            visitCorrodeDeviceBox: (box: CorrodeDeviceBox) => (
                <CorrodeDeviceEditor lifecycle={lifecycle}
                                     service={service}
                                     adapter={service.project.boxAdapters.adapterFor(box, CorrodeDeviceBoxAdapter)}
                                     deviceHost={deviceHost}/>
            ),
            visitFoldDeviceBox: (box: FoldDeviceBox) => (
                <FoldDeviceEditor lifecycle={lifecycle}
                                  service={service}
                                  adapter={service.project.boxAdapters.adapterFor(box, FoldDeviceBoxAdapter)}
                                  deviceHost={deviceHost}/>
            ),
            visitCompressorDeviceBox: (box: CompressorDeviceBox) => (
                <CompressorDeviceEditor lifecycle={lifecycle}
                                        service={service}
                                        adapter={service.project.boxAdapters.adapterFor(box, CompressorDeviceBoxAdapter)}
                                        deviceHost={deviceHost}/>
            ),
            visitGateDeviceBox: (box: GateDeviceBox) => (
                <GateDeviceEditor lifecycle={lifecycle}
                                  service={service}
                                  adapter={service.project.boxAdapters.adapterFor(box, GateDeviceBoxAdapter)}
                                  deviceHost={deviceHost}/>
            ),
            visitReverbDeviceBox: (box: ReverbDeviceBox) => (
                <ReverbDeviceEditor lifecycle={lifecycle}
                                    service={service}
                                    adapter={service.project.boxAdapters.adapterFor(box, ReverbDeviceBoxAdapter)}
                                    deviceHost={deviceHost}/>
            ),
            visitRevampDeviceBox: (box: RevampDeviceBox) => (
                <RevampDeviceEditor lifecycle={lifecycle}
                                    service={service}
                                    adapter={service.project.boxAdapters.adapterFor(box, RevampDeviceBoxAdapter)}
                                    deviceHost={deviceHost}/>
            ),
            visitModularDeviceBox: (box: ModularDeviceBox) => (
                <ModularDeviceEditor lifecycle={lifecycle}
                                     service={service}
                                     adapter={service.project.boxAdapters.adapterFor(box, ModularDeviceBoxAdapter)}
                                     deviceHost={deviceHost}/>
            ),
            visitNeuralAmpDeviceBox: (box: NeuralAmpDeviceBox) => (
                <NeuralAmpDeviceEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, NeuralAmpDeviceBoxAdapter)}
                                       deviceHost={deviceHost}/>
            ),
            visitWclapDeviceBox: (box: WclapDeviceBox) => (
                <WclapDeviceEditor lifecycle={lifecycle}
                                   service={service}
                                   adapter={service.project.boxAdapters.adapterFor(box, WclapDeviceBoxAdapter)}
                                   deviceHost={deviceHost}/>
            ),
            visitVocoderDeviceBox: (box: VocoderDeviceBox) => (
                <VocoderDeviceEditor lifecycle={lifecycle}
                                     service={service}
                                     adapter={service.project.boxAdapters.adapterFor(box, VocoderDeviceBoxAdapter)}
                                     deviceHost={deviceHost}/>
            ),
            visitWaveshaperDeviceBox: (box: WaveshaperDeviceBox) => (
                <WaveshaperDeviceEditor lifecycle={lifecycle}
                                        service={service}
                                        adapter={service.project.boxAdapters.adapterFor(box, WaveshaperDeviceBoxAdapter)}
                                        deviceHost={deviceHost}/>
            ),
            visitWerkstattDeviceBox: (box: WerkstattDeviceBox) => (
                <WerkstattDeviceEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, WerkstattDeviceBoxAdapter)}
                                       deviceHost={deviceHost}/>
            )
        }), `No AudioEffectDeviceEditor found for ${box}`)
}