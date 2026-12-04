import {EffectDevicePlaceholderBox, EffectDeviceSchemaBox} from "@opendaw/lib-box"
import {
    ArpeggioDeviceBox,
    AudioEffectCompositeBox,
    AudioSinkDeviceBox,
    StereoCompositeBox,
    MidSideCompositeBox,
    CompressorDeviceBox,
    ConvolverDeviceBox,
    DelayDeviceBox,
    GateDeviceBox,
    ModularDeviceBox,
    NeuralAmpDeviceBox,
    ScaleMatrixDeviceBox,
    ChordKeysDeviceBox,
    WclapDeviceBox,
    WclapMidiEffectBox,
    RevampDeviceBox,
    UnknownAudioEffectDeviceBox,
    UnknownMidiEffectDeviceBox,
    VocoderDeviceBox,
    SpielwerkDeviceBox,
    WerkstattDeviceBox,
    ZeitgeistDeviceBox,
    FrequencySplitBox,
    AudioFxBundlerBox,
    MidiFxBundlerBox
} from "@opendaw/studio-boxes"

export type EffectBox =
    | ArpeggioDeviceBox | ZeitgeistDeviceBox | UnknownMidiEffectDeviceBox
    | SpielwerkDeviceBox | WclapMidiEffectBox | ScaleMatrixDeviceBox | ChordKeysDeviceBox
    | DelayDeviceBox | RevampDeviceBox
    | ModularDeviceBox | UnknownAudioEffectDeviceBox | CompressorDeviceBox | GateDeviceBox
    | ConvolverDeviceBox | NeuralAmpDeviceBox | WclapDeviceBox | VocoderDeviceBox
    | AudioSinkDeviceBox
    | WerkstattDeviceBox | AudioEffectCompositeBox | StereoCompositeBox | MidSideCompositeBox
    | FrequencySplitBox | AudioFxBundlerBox | MidiFxBundlerBox
    | EffectDeviceSchemaBox | EffectDevicePlaceholderBox
