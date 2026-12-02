import {DelayDeviceBox} from "./audio-effects/DelayDeviceBox"
import {DeviceInterfaceKnobBox, ModularDeviceBox} from "./modular"
import {RevampDeviceBox} from "./audio-effects/RevampDeviceBox"
import {ReverbDeviceBox} from "./audio-effects/ReverbDeviceBox"
import {TapeDeviceBox} from "./instruments/TapeDeviceBox"
import {VaporisateurDeviceBox} from "./instruments/VaporisateurDeviceBox"
import {ArpeggioDeviceBox} from "./midi-effects/ArpeggioDeviceBox"
import {PitchDeviceBox} from "./midi-effects/PitchDeviceBox"
import {NoteFilterDeviceBox} from "./midi-effects/NoteFilterDeviceBox"
import {ScaleMatrixDeviceBox} from "./midi-effects/ScaleMatrixDeviceBox"
import {ChordKeysDeviceBox} from "./midi-effects/ChordKeysDeviceBox"
import {EuclidDeviceBox} from "./midi-effects/EuclidDeviceBox"
import {EuclidLaneBox} from "./midi-effects/EuclidLaneBox"
import {NeonDeviceBox} from "./instruments/NeonDeviceBox"
import {WclapInstrumentBox} from "./instruments/WclapInstrumentBox"
import {TubularDeviceBox} from "./instruments/TubularDeviceBox"
import {SurgeonDeviceBox} from "./instruments/SurgeonDeviceBox"
import {OpenDrumKickDeviceBox} from "./instruments/OpenDrumKickDeviceBox"
import {OpenDrumPercDeviceBox} from "./instruments/OpenDrumPercDeviceBox"
import {OpenDrumBellDeviceBox} from "./instruments/OpenDrumBellDeviceBox"
import {OpenDrumCymbalDeviceBox} from "./instruments/OpenDrumCymbalDeviceBox"
import {OpenDrumShakerDeviceBox} from "./instruments/OpenDrumShakerDeviceBox"
import {OpenDrumHatDeviceBox} from "./instruments/OpenDrumHatDeviceBox"
import {OpenDrumRimDeviceBox} from "./instruments/OpenDrumRimDeviceBox"
import {OpenDrumTomDeviceBox} from "./instruments/OpenDrumTomDeviceBox"
import {OpenDrumClapDeviceBox} from "./instruments/OpenDrumClapDeviceBox"
import {OpenDrumSnareDeviceBox} from "./instruments/OpenDrumSnareDeviceBox"
import {NanoDeviceBox} from "./instruments/NanoDeviceBox"
import {PlayfieldDeviceBox, PlayfieldSampleBox} from "./instruments/PlayfieldDeviceBox"
import {SamplerDeviceBox} from "./instruments/SamplerDeviceBox"
import {SamplerZoneBox} from "./instruments/SamplerZoneBox"
import {SamplerGroupBox} from "./instruments/SamplerGroupBox"
import {SamplerModulationBox} from "./instruments/SamplerModulationBox"
import {StereoToolDeviceBox} from "./audio-effects/StereoToolDeviceBox"
import {ZeitgeistDeviceBox} from "./midi-effects/ZeitGeistDeviceBox"
import {UnknownAudioEffectDevice} from "./audio-effects/UnknownAudioEffectDevice"
import {UnknownMidiEffectDevice} from "./midi-effects/UnknownMidiEffectDevice"
import {SoundfontDeviceBox} from "./instruments/SoundfontDeviceBox"
import {MaximizerDeviceBox} from "./audio-effects/MaximizerDeviceBox"
import {MasteringDeviceBox} from "./audio-effects/MasteringDeviceBox"
import {CompressorDeviceBox} from "./audio-effects/CompressorDeviceBox"
import {AutotuneDeviceBox} from "./audio-effects/AutotuneDeviceBox"
import {CrusherDeviceBox} from "./audio-effects/CrusherDeviceBox"
import {CorrodeDeviceBox} from "./audio-effects/CorrodeDeviceBox"
import {FoldDeviceBox} from "./audio-effects/FoldDeviceBox"
import {MIDIOutputDeviceBox} from "./instruments/MIDIOutputDeviceBox"
import {VelocityDeviceBox} from "./midi-effects/VelocityDeviceBox"
import {MIDIOutputBox} from "./instruments/MIDIOutputBox"
import {MIDIOutputParameterBox} from "./instruments/MIDIOutputParameterBox"
import {TidalDeviceBox} from "./audio-effects/TidalDeviceBox"
import {TunerDeviceBox} from "./audio-effects/TunerDeviceBox"
import {DattorroReverbDeviceBox} from "./audio-effects/DattorroReverbDeviceBox"
import {GateDeviceBox} from "./audio-effects/GateDeviceBox"
import {NeuralAmpDeviceBox} from "./audio-effects/NeuralAmpDeviceBox"
import {WclapDeviceBox} from "./audio-effects/WclapDeviceBox"
import {WclapParameterBox} from "./audio-effects/WclapParameterBox"
import {WclapMidiEffectBox} from "./midi-effects/WclapMidiEffectBox"
import {WclapSampleBox} from "./audio-effects/WclapSampleBox"
import {VocoderDeviceBox} from "./audio-effects/VocoderDeviceBox"
import {WaveshaperDeviceBox} from "./audio-effects/WaveshaperDeviceBox"
import {WerkstattDeviceBox} from "./audio-effects/WerkstattDeviceBox"
import {WerkstattParameterBox} from "./audio-effects/WerkstattParameterBox"
import {WerkstattSampleBox} from "./audio-effects/WerkstattSampleBox"
import {WerkstattSidechainBox} from "./audio-effects/WerkstattSidechainBox"
import {ScriptRecordBox} from "./audio-effects/ScriptRecordBox"
import {ScriptValueBox} from "./audio-effects/ScriptValueBox"
import {ScriptBufferBox} from "./audio-effects/ScriptBufferBox"
import {ScriptBufferChunkBox} from "./audio-effects/ScriptBufferChunkBox"
import {SpielwerkDeviceBox} from "./midi-effects/SpielwerkDeviceBox"
import {ApparatDeviceBox} from "./instruments/ApparatDeviceBox"
import {CubedDeviceBox} from "./instruments/CubedDeviceBox"
import {KorpusDeviceBox} from "./instruments/KorpusDeviceBox"
import {GuitarDeviceBox} from "./instruments/GuitarDeviceBox"
import {NoopInstrumentBox} from "./instruments/NoopInstrumentBox"
import {InstrumentCompositeBox} from "./instruments/InstrumentCompositeBox"
import {InstrumentCompositeCellBox} from "./instruments/InstrumentCompositeCellBox"
import {AudioEffectCompositeBox} from "./audio-effects/AudioEffectCompositeBox"
import {AudioEffectCompositeCellBox} from "./audio-effects/AudioEffectCompositeCellBox"
import {StereoCompositeBox} from "./audio-effects/StereoCompositeBox"
import {FrequencySplitBox} from "./audio-effects/FrequencySplitBox"
import {MidSideCompositeBox} from "./audio-effects/MidSideCompositeBox"
import {AudioFxBundlerBox} from "./fx-bundler/AudioFxBundlerBox"
import {MidiFxBundlerBox} from "./fx-bundler/MidiFxBundlerBox"
import {FxBundlerMacroBox} from "./fx-bundler/FxBundlerMacroBox"
import {FxBundlerMappingBox} from "./fx-bundler/FxBundlerMappingBox"
import {ConvolverDeviceBox} from "./audio-effects/ConvolverDeviceBox"
import {AudioSinkDeviceBox} from "./audio-effects/AudioSinkDeviceBox"

export const DeviceDefinitions = [
    UnknownAudioEffectDevice,
    UnknownMidiEffectDevice,
    DeviceInterfaceKnobBox,
    ModularDeviceBox,
    StereoToolDeviceBox,
    MaximizerDeviceBox,
    MasteringDeviceBox,
    CompressorDeviceBox,
    GateDeviceBox,
    DelayDeviceBox,
    AutotuneDeviceBox,
    TunerDeviceBox,
    CrusherDeviceBox,
    CorrodeDeviceBox,
    DattorroReverbDeviceBox,
    ConvolverDeviceBox,
    VelocityDeviceBox,
    FoldDeviceBox,
    TidalDeviceBox,
    RevampDeviceBox,
    ReverbDeviceBox,
    VaporisateurDeviceBox,
    MIDIOutputDeviceBox,
    MIDIOutputBox,
    MIDIOutputParameterBox,
    SoundfontDeviceBox,
    NeonDeviceBox,
    WclapInstrumentBox,
    TubularDeviceBox,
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
    NanoDeviceBox,
    PlayfieldDeviceBox,
    PlayfieldSampleBox,
    SamplerDeviceBox,
    SamplerZoneBox,
    SamplerGroupBox,
    SamplerModulationBox,
    TapeDeviceBox,
    ArpeggioDeviceBox,
    PitchDeviceBox,
    NoteFilterDeviceBox,
    ScaleMatrixDeviceBox,
    ChordKeysDeviceBox,
    EuclidDeviceBox,
    EuclidLaneBox,
    ZeitgeistDeviceBox,
    NeuralAmpDeviceBox,
    WclapDeviceBox,
    WclapParameterBox,
    WclapMidiEffectBox,
    WclapSampleBox,
    VocoderDeviceBox,
    WaveshaperDeviceBox,
    WerkstattDeviceBox,
    WerkstattParameterBox,
    WerkstattSampleBox,
    WerkstattSidechainBox,
    ScriptRecordBox,
    ScriptValueBox,
    ScriptBufferBox,
    ScriptBufferChunkBox,
    SpielwerkDeviceBox,
    ApparatDeviceBox,
    CubedDeviceBox,
    KorpusDeviceBox,
    GuitarDeviceBox,
    NoopInstrumentBox,
    InstrumentCompositeBox,
    InstrumentCompositeCellBox,
    AudioEffectCompositeBox,
    AudioEffectCompositeCellBox,
    StereoCompositeBox,
    FrequencySplitBox,
    MidSideCompositeBox,
    AudioFxBundlerBox,
    MidiFxBundlerBox,
    FxBundlerMacroBox,
    FxBundlerMappingBox,
    AudioSinkDeviceBox,
    SurgeonDeviceBox
]