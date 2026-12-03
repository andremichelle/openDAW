import {PlaceholderDeviceEditor} from "@/ui/devices/PlaceholderDeviceEditor.tsx"
import {PluginDeviceEditor} from "@/ui/devices/PluginDeviceEditor.tsx"
import {LazyEditor} from "@/ui/devices/LazyEditor"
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
import {ModularDeviceEditor} from "@/ui/devices/audio-effects/ModularDeviceEditor.tsx"
import {asDefined, Lifecycle} from "@opendaw/lib-std"
import {Box, PlaceholderBox, SchemaBox} from "@opendaw/lib-box"
import {TapeDeviceEditor} from "@/ui/devices/instruments/TapeDeviceEditor.tsx"
import {AudioBusEditor} from "@/ui/devices/AudioBusEditor.tsx"
import {PlayfieldDeviceEditor} from "./instruments/PlayfieldDeviceEditor"
import {InstrumentCompositeDeviceEditor} from "./instruments/InstrumentCompositeDeviceEditor"
import {AudioSinkDeviceEditor} from "./audio-effects/AudioSinkDeviceEditor"
import {PlayfieldSampleEditor} from "./instruments/PlayfieldSampleEditor"
import {UnknownEffectDeviceEditor} from "@/ui/devices/UnknownEffectDeviceEditor"
import {StudioService} from "@/service/StudioService"
import {MIDIOutputDeviceEditor} from "@/ui/devices/instruments/MIDIOutputDeviceEditor"
import {WclapDeviceEditor} from "@/ui/devices/audio-effects/WclapDeviceEditor"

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
            visitArpeggioDeviceBox: (box: ArpeggioDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/midi-effects/ArpeggioDeviceEditor"), ({ArpeggioDeviceEditor}) => (
                <ArpeggioDeviceEditor lifecycle={lifecycle}
                                      service={service}
                                      adapter={service.project.boxAdapters.adapterFor(box, ArpeggioDeviceBoxAdapter)}
                                      deviceHost={deviceHost}/>
            )),
            visitPitchDeviceBox: (box: PitchDeviceBox) => LazyEditor.of(lifecycle, () => import("./midi-effects/PitchDeviceEditor"), ({PitchDeviceEditor}) => (
                <PitchDeviceEditor lifecycle={lifecycle}
                                   service={service}
                                   adapter={service.project.boxAdapters.adapterFor(box, PitchDeviceBoxAdapter)}
                                   deviceHost={deviceHost}/>
            )),
            visitNoteFilterDeviceBox: (box: NoteFilterDeviceBox) => LazyEditor.of(lifecycle, () => import("./midi-effects/NoteFilterDeviceEditor"), ({NoteFilterDeviceEditor}) => (
                <NoteFilterDeviceEditor lifecycle={lifecycle}
                                        service={service}
                                        adapter={service.project.boxAdapters.adapterFor(box, NoteFilterDeviceBoxAdapter)}
                                        deviceHost={deviceHost}/>
            )),
            visitScaleMatrixDeviceBox: (box: ScaleMatrixDeviceBox) => LazyEditor.of(lifecycle, () => import("./midi-effects/ScaleMatrixDeviceEditor"), ({ScaleMatrixDeviceEditor}) => (
                <ScaleMatrixDeviceEditor lifecycle={lifecycle}
                                         service={service}
                                         adapter={service.project.boxAdapters.adapterFor(box, ScaleMatrixDeviceBoxAdapter)}
                                         deviceHost={deviceHost}/>
            )),
            visitChordKeysDeviceBox: (box: ChordKeysDeviceBox) => LazyEditor.of(lifecycle, () => import("./midi-effects/ChordKeysDeviceEditor"), ({ChordKeysDeviceEditor}) => (
                <ChordKeysDeviceEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, ChordKeysDeviceBoxAdapter)}
                                       deviceHost={deviceHost}/>
            )),
            visitEuclidDeviceBox: (box: EuclidDeviceBox) => LazyEditor.of(lifecycle, () => import("./midi-effects/EuclidDeviceEditor"), ({EuclidDeviceEditor}) => (
                <EuclidDeviceEditor lifecycle={lifecycle}
                                    service={service}
                                    adapter={service.project.boxAdapters.adapterFor(box, EuclidDeviceBoxAdapter)}
                                    deviceHost={deviceHost}/>
            )),
            visitVelocityDeviceBox: (box: VelocityDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/midi-effects/VelocityDeviceEditor"), ({VelocityDeviceEditor}) => (
                <VelocityDeviceEditor lifecycle={lifecycle}
                                      service={service}
                                      adapter={service.project.boxAdapters.adapterFor(box, VelocityDeviceBoxAdapter)}
                                      deviceHost={deviceHost}/>
            )),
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
            visitZeitgeistDeviceBox: (box: ZeitgeistDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/midi-effects/ZeitgeistDeviceEditor"), ({ZeitgeistDeviceEditor}) => (
                <ZeitgeistDeviceEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, ZeitgeistDeviceBoxAdapter)}
                                       deviceHost={deviceHost}/>
            )),
            visitSpielwerkDeviceBox: (box: SpielwerkDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/midi-effects/SpielwerkDeviceEditor"), ({SpielwerkDeviceEditor}) => (
                <SpielwerkDeviceEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, SpielwerkDeviceBoxAdapter)}
                                       deviceHost={deviceHost}/>
            ))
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
            visitApparatDeviceBox: (box: ApparatDeviceBox) => LazyEditor.of(lifecycle, () => import("./instruments/ApparatDeviceEditor"), ({ApparatDeviceEditor}) => (
                <ApparatDeviceEditor lifecycle={lifecycle}
                                     service={service}
                                     adapter={service.project.boxAdapters.adapterFor(box, ApparatDeviceBoxAdapter)}
                                     deviceHost={deviceHost}/>
            )),
            visitTapeDeviceBox: (box: TapeDeviceBox): JsxValue => (
                <TapeDeviceEditor lifecycle={lifecycle}
                                  service={service}
                                  adapter={service.project.boxAdapters.adapterFor(box, TapeDeviceBoxAdapter)}
                                  deviceHost={deviceHost}/>
            ),
            visitCubedDeviceBox: (box: CubedDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/instruments/CubedDeviceEditor"), ({CubedDeviceEditor}) => (
                <CubedDeviceEditor lifecycle={lifecycle}
                                   service={service}
                                   adapter={service.project.boxAdapters.adapterFor(box, CubedDeviceBoxAdapter)}
                                   deviceHost={deviceHost}/>
            )),
            visitKorpusDeviceBox: (box: KorpusDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/instruments/KorpusDeviceEditor"), ({KorpusDeviceEditor}) => (
                <KorpusDeviceEditor lifecycle={lifecycle}
                                    service={service}
                                    adapter={service.project.boxAdapters.adapterFor(box, KorpusDeviceBoxAdapter)}
                                    deviceHost={deviceHost}/>
            )),
            visitGuitarDeviceBox: (box: GuitarDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/instruments/GuitarDeviceEditor"), ({GuitarDeviceEditor}) => (
                <GuitarDeviceEditor lifecycle={lifecycle}
                                    service={service}
                                    adapter={service.project.boxAdapters.adapterFor(box, GuitarDeviceBoxAdapter)}
                                    deviceHost={deviceHost}/>
            )),
            visitVaporisateurDeviceBox: (box: VaporisateurDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/instruments/VaporisateurDeviceEditor"), ({VaporisateurDeviceEditor}) => (
                <VaporisateurDeviceEditor lifecycle={lifecycle}
                                          service={service}
                                          adapter={service.project.boxAdapters.adapterFor(box, VaporisateurDeviceBoxAdapter)}
                                          deviceHost={deviceHost}/>
            )),
            visitNeonDeviceBox: (box: NeonDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/instruments/NeonDeviceEditor"), ({NeonDeviceEditor}) => (
                <NeonDeviceEditor lifecycle={lifecycle}
                                     service={service}
                                     adapter={service.project.boxAdapters.adapterFor(box, NeonDeviceBoxAdapter)}
                                     deviceHost={deviceHost}/>
            )),
            visitOpenDrumKickDeviceBox: (box: OpenDrumKickDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/instruments/OpenDrumKickDeviceEditor"), ({OpenDrumKickDeviceEditor}) => (
                <OpenDrumKickDeviceEditor lifecycle={lifecycle}
                                          service={service}
                                          adapter={service.project.boxAdapters.adapterFor(box, OpenDrumKickDeviceBoxAdapter)}
                                          deviceHost={deviceHost}/>
            )),
            visitOpenDrumPercDeviceBox: (box: OpenDrumPercDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/instruments/OpenDrumPercDeviceEditor"), ({OpenDrumPercDeviceEditor}) => (
                <OpenDrumPercDeviceEditor lifecycle={lifecycle}
                                          service={service}
                                          adapter={service.project.boxAdapters.adapterFor(box, OpenDrumPercDeviceBoxAdapter)}
                                          deviceHost={deviceHost}/>
            )),
            visitOpenDrumBellDeviceBox: (box: OpenDrumBellDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/instruments/OpenDrumBellDeviceEditor"), ({OpenDrumBellDeviceEditor}) => (
                <OpenDrumBellDeviceEditor lifecycle={lifecycle}
                                          service={service}
                                          adapter={service.project.boxAdapters.adapterFor(box, OpenDrumBellDeviceBoxAdapter)}
                                          deviceHost={deviceHost}/>
            )),
            visitOpenDrumCymbalDeviceBox: (box: OpenDrumCymbalDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/instruments/OpenDrumCymbalDeviceEditor"), ({OpenDrumCymbalDeviceEditor}) => (
                <OpenDrumCymbalDeviceEditor lifecycle={lifecycle}
                                            service={service}
                                            adapter={service.project.boxAdapters.adapterFor(box, OpenDrumCymbalDeviceBoxAdapter)}
                                            deviceHost={deviceHost}/>
            )),
            visitOpenDrumShakerDeviceBox: (box: OpenDrumShakerDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/instruments/OpenDrumShakerDeviceEditor"), ({OpenDrumShakerDeviceEditor}) => (
                <OpenDrumShakerDeviceEditor lifecycle={lifecycle}
                                            service={service}
                                            adapter={service.project.boxAdapters.adapterFor(box, OpenDrumShakerDeviceBoxAdapter)}
                                            deviceHost={deviceHost}/>
            )),
            visitOpenDrumHatDeviceBox: (box: OpenDrumHatDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/instruments/OpenDrumHatDeviceEditor"), ({OpenDrumHatDeviceEditor}) => (
                <OpenDrumHatDeviceEditor lifecycle={lifecycle}
                                         service={service}
                                         adapter={service.project.boxAdapters.adapterFor(box, OpenDrumHatDeviceBoxAdapter)}
                                         deviceHost={deviceHost}/>
            )),
            visitOpenDrumRimDeviceBox: (box: OpenDrumRimDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/instruments/OpenDrumRimDeviceEditor"), ({OpenDrumRimDeviceEditor}) => (
                <OpenDrumRimDeviceEditor lifecycle={lifecycle}
                                         service={service}
                                         adapter={service.project.boxAdapters.adapterFor(box, OpenDrumRimDeviceBoxAdapter)}
                                         deviceHost={deviceHost}/>
            )),
            visitOpenDrumTomDeviceBox: (box: OpenDrumTomDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/instruments/OpenDrumTomDeviceEditor"), ({OpenDrumTomDeviceEditor}) => (
                <OpenDrumTomDeviceEditor lifecycle={lifecycle}
                                         service={service}
                                         adapter={service.project.boxAdapters.adapterFor(box, OpenDrumTomDeviceBoxAdapter)}
                                         deviceHost={deviceHost}/>
            )),
            visitOpenDrumClapDeviceBox: (box: OpenDrumClapDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/instruments/OpenDrumClapDeviceEditor"), ({OpenDrumClapDeviceEditor}) => (
                <OpenDrumClapDeviceEditor lifecycle={lifecycle}
                                          service={service}
                                          adapter={service.project.boxAdapters.adapterFor(box, OpenDrumClapDeviceBoxAdapter)}
                                          deviceHost={deviceHost}/>
            )),
            visitOpenDrumSnareDeviceBox: (box: OpenDrumSnareDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/instruments/OpenDrumSnareDeviceEditor"), ({OpenDrumSnareDeviceEditor}) => (
                <OpenDrumSnareDeviceEditor lifecycle={lifecycle}
                                           service={service}
                                           adapter={service.project.boxAdapters.adapterFor(box, OpenDrumSnareDeviceBoxAdapter)}
                                           deviceHost={deviceHost}/>
            )),
            visitWclapInstrumentBox: (box: WclapInstrumentBox): JsxValue => (
                <WclapDeviceEditor lifecycle={lifecycle}
                                   service={service}
                                   adapter={service.project.boxAdapters.adapterFor(box, WclapInstrumentBoxAdapter)}
                                   deviceHost={deviceHost}/>
            ),
            visitTubularDeviceBox: (box: TubularDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/instruments/TubularDeviceEditor"), ({TubularDeviceEditor}) => (
                <TubularDeviceEditor lifecycle={lifecycle}
                                     service={service}
                                     adapter={service.project.boxAdapters.adapterFor(box, TubularDeviceBoxAdapter)}
                                     deviceHost={deviceHost}/>
            )),
            visitSurgeonDeviceBox: (box: SurgeonDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/instruments/SurgeonDeviceEditor"), ({SurgeonDeviceEditor}) => (
                <SurgeonDeviceEditor lifecycle={lifecycle}
                                     service={service}
                                     adapter={service.project.boxAdapters.adapterFor(box, SurgeonDeviceBoxAdapter)}
                                     deviceHost={deviceHost}/>
            )),
            visitMIDIOutputDeviceBox: (box: MIDIOutputDeviceBox): JsxValue => (
                <MIDIOutputDeviceEditor lifecycle={lifecycle}
                                        service={service}
                                        adapter={service.project.boxAdapters.adapterFor(box, MIDIOutputDeviceBoxAdapter)}
                                        deviceHost={deviceHost}/>
            ),
            visitSoundfontDeviceBox: (box: SoundfontDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/instruments/SoundfontDeviceEditor"), ({SoundfontDeviceEditor}) => (
                <SoundfontDeviceEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, SoundfontDeviceBoxAdapter)}
                                       deviceHost={deviceHost}/>
            )),
            visitSamplerDeviceBox: (box: SamplerDeviceBox) => LazyEditor.of(lifecycle, () => import("./instruments/SamplerDeviceEditor"), ({SamplerDeviceEditor}) => (
                <SamplerDeviceEditor lifecycle={lifecycle}
                                     service={service}
                                     adapter={service.project.boxAdapters.adapterFor(box, SamplerDeviceBoxAdapter)}
                                     deviceHost={deviceHost}/>
            )),
            visitNanoDeviceBox: (box: NanoDeviceBox) => LazyEditor.of(lifecycle, () => import("./instruments/NanoDeviceEditor"), ({NanoDeviceEditor}) => (
                <NanoDeviceEditor lifecycle={lifecycle}
                                  service={service}
                                  adapter={service.project.boxAdapters.adapterFor(box, NanoDeviceBoxAdapter)}
                                  deviceHost={deviceHost}/>
            )),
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
            visitStereoToolDeviceBox: (box: StereoToolDeviceBox) => LazyEditor.of(lifecycle, () => import("./audio-effects/StereoToolDeviceEditor"), ({StereoToolDeviceEditor}) => (
                <StereoToolDeviceEditor lifecycle={lifecycle}
                                        service={service}
                                        adapter={service.project.boxAdapters.adapterFor(box, StereoToolDeviceBoxAdapter)}
                                        deviceHost={deviceHost}/>
            )),
            visitAudioSinkDeviceBox: (box: AudioSinkDeviceBox) => (
                <AudioSinkDeviceEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, AudioSinkDeviceBoxAdapter)}
                                       deviceHost={deviceHost}/>
            ),
            visitMaximizerDeviceBox: (box: MaximizerDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/audio-effects/MaximizerDeviceEditor"), ({MaximizerDeviceEditor}) => (
                <MaximizerDeviceEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, MaximizerDeviceBoxAdapter)}
                                       deviceHost={deviceHost}/>
            )),
            visitDelayDeviceBox: (box: DelayDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/audio-effects/DelayDeviceEditor"), ({DelayDeviceEditor}) => (
                <DelayDeviceEditor lifecycle={lifecycle}
                                   service={service}
                                   adapter={service.project.boxAdapters.adapterFor(box, DelayDeviceBoxAdapter)}
                                   deviceHost={deviceHost}/>
            )),
            visitConvolverDeviceBox: (box: ConvolverDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/audio-effects/ConvolverDeviceEditor"), ({ConvolverDeviceEditor}) => (
                <ConvolverDeviceEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, ConvolverDeviceBoxAdapter)}
                                       deviceHost={deviceHost}/>
            )),
            visitDattorroReverbDeviceBox: (box: DattorroReverbDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/audio-effects/DattorroReverbDeviceEditor"), ({DattorroReverbDeviceEditor}) => (
                <DattorroReverbDeviceEditor lifecycle={lifecycle}
                                            service={service}
                                            adapter={service.project.boxAdapters.adapterFor(box, DattorroReverbDeviceBoxAdapter)}
                                            deviceHost={deviceHost}/>
            )),
            visitTidalDeviceBox: (box: TidalDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/audio-effects/TidalDeviceEditor"), ({TidalDeviceEditor}) => (
                <TidalDeviceEditor lifecycle={lifecycle}
                                   service={service}
                                   adapter={service.project.boxAdapters.adapterFor(box, TidalDeviceBoxAdapter)}
                                   deviceHost={deviceHost}/>
            )),
            visitTunerDeviceBox: (box: TunerDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/audio-effects/TunerDeviceEditor"), ({TunerDeviceEditor}) => (
                <TunerDeviceEditor lifecycle={lifecycle} service={service}
                                   adapter={service.project.boxAdapters.adapterFor(box, TunerDeviceBoxAdapter)}
                                   deviceHost={deviceHost}/>
            )),
            visitAutotuneDeviceBox: (box: AutotuneDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/audio-effects/AutotuneDeviceEditor"), ({AutotuneDeviceEditor}) => (
                <AutotuneDeviceEditor lifecycle={lifecycle}
                                      service={service}
                                      adapter={service.project.boxAdapters.adapterFor(box, AutotuneDeviceBoxAdapter)}
                                      deviceHost={deviceHost}/>
            )),
            visitCrusherDeviceBox: (box: CrusherDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/audio-effects/CrusherDeviceEditor"), ({CrusherDeviceEditor}) => (
                <CrusherDeviceEditor lifecycle={lifecycle}
                                     service={service}
                                     adapter={service.project.boxAdapters.adapterFor(box, CrusherDeviceBoxAdapter)}
                                     deviceHost={deviceHost}/>
            )),
            visitCorrodeDeviceBox: (box: CorrodeDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/audio-effects/CorrodeDeviceEditor"), ({CorrodeDeviceEditor}) => (
                <CorrodeDeviceEditor lifecycle={lifecycle}
                                     service={service}
                                     adapter={service.project.boxAdapters.adapterFor(box, CorrodeDeviceBoxAdapter)}
                                     deviceHost={deviceHost}/>
            )),
            visitFoldDeviceBox: (box: FoldDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/audio-effects/FoldDeviceEditor"), ({FoldDeviceEditor}) => (
                <FoldDeviceEditor lifecycle={lifecycle}
                                  service={service}
                                  adapter={service.project.boxAdapters.adapterFor(box, FoldDeviceBoxAdapter)}
                                  deviceHost={deviceHost}/>
            )),
            visitCompressorDeviceBox: (box: CompressorDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/audio-effects/CompressorDeviceEditor"), ({CompressorDeviceEditor}) => (
                <CompressorDeviceEditor lifecycle={lifecycle}
                                        service={service}
                                        adapter={service.project.boxAdapters.adapterFor(box, CompressorDeviceBoxAdapter)}
                                        deviceHost={deviceHost}/>
            )),
            visitGateDeviceBox: (box: GateDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/audio-effects/GateDeviceEditor"), ({GateDeviceEditor}) => (
                <GateDeviceEditor lifecycle={lifecycle}
                                  service={service}
                                  adapter={service.project.boxAdapters.adapterFor(box, GateDeviceBoxAdapter)}
                                  deviceHost={deviceHost}/>
            )),
            visitReverbDeviceBox: (box: ReverbDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/audio-effects/ReverbDeviceEditor"), ({ReverbDeviceEditor}) => (
                <ReverbDeviceEditor lifecycle={lifecycle}
                                    service={service}
                                    adapter={service.project.boxAdapters.adapterFor(box, ReverbDeviceBoxAdapter)}
                                    deviceHost={deviceHost}/>
            )),
            visitRevampDeviceBox: (box: RevampDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/audio-effects/RevampDeviceEditor"), ({RevampDeviceEditor}) => (
                <RevampDeviceEditor lifecycle={lifecycle}
                                    service={service}
                                    adapter={service.project.boxAdapters.adapterFor(box, RevampDeviceBoxAdapter)}
                                    deviceHost={deviceHost}/>
            )),
            visitModularDeviceBox: (box: ModularDeviceBox) => (
                <ModularDeviceEditor lifecycle={lifecycle}
                                     service={service}
                                     adapter={service.project.boxAdapters.adapterFor(box, ModularDeviceBoxAdapter)}
                                     deviceHost={deviceHost}/>
            ),
            visitNeuralAmpDeviceBox: (box: NeuralAmpDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/audio-effects/NeuralAmpDeviceEditor"), ({NeuralAmpDeviceEditor}) => (
                <NeuralAmpDeviceEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, NeuralAmpDeviceBoxAdapter)}
                                       deviceHost={deviceHost}/>
            )),
            visitWclapDeviceBox: (box: WclapDeviceBox) => (
                <WclapDeviceEditor lifecycle={lifecycle}
                                   service={service}
                                   adapter={service.project.boxAdapters.adapterFor(box, WclapDeviceBoxAdapter)}
                                   deviceHost={deviceHost}/>
            ),
            visitVocoderDeviceBox: (box: VocoderDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/audio-effects/VocoderDeviceEditor"), ({VocoderDeviceEditor}) => (
                <VocoderDeviceEditor lifecycle={lifecycle}
                                     service={service}
                                     adapter={service.project.boxAdapters.adapterFor(box, VocoderDeviceBoxAdapter)}
                                     deviceHost={deviceHost}/>
            )),
            visitWaveshaperDeviceBox: (box: WaveshaperDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/audio-effects/WaveshaperDeviceEditor"), ({WaveshaperDeviceEditor}) => (
                <WaveshaperDeviceEditor lifecycle={lifecycle}
                                        service={service}
                                        adapter={service.project.boxAdapters.adapterFor(box, WaveshaperDeviceBoxAdapter)}
                                        deviceHost={deviceHost}/>
            )),
            visitWerkstattDeviceBox: (box: WerkstattDeviceBox) => LazyEditor.of(lifecycle, () => import("@/ui/devices/audio-effects/WerkstattDeviceEditor"), ({WerkstattDeviceEditor}) => (
                <WerkstattDeviceEditor lifecycle={lifecycle}
                                       service={service}
                                       adapter={service.project.boxAdapters.adapterFor(box, WerkstattDeviceBoxAdapter)}
                                       deviceHost={deviceHost}/>
            ))
        }), `No AudioEffectDeviceEditor found for ${box}`)
}