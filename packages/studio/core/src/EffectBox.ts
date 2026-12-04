import {EffectDevicePlaceholderBox, EffectDeviceSchemaBox} from "@opendaw/lib-box"
import {
    ArpeggioDeviceBox,
    AudioEffectCompositeBox,
    AudioSinkDeviceBox,
    StereoCompositeBox,
    MidSideCompositeBox,
    DelayDeviceBox,
    ModularDeviceBox,
    NeuralAmpDeviceBox,
    WclapDeviceBox,
    WclapMidiEffectBox,
    RevampDeviceBox,
    UnknownAudioEffectDeviceBox,
    UnknownMidiEffectDeviceBox,
    SpielwerkDeviceBox,
    WerkstattDeviceBox,
    ZeitgeistDeviceBox,
    FrequencySplitBox,
    AudioFxBundlerBox,
    MidiFxBundlerBox
} from "@opendaw/studio-boxes"

export type EffectBox =
    | ArpeggioDeviceBox | ZeitgeistDeviceBox | UnknownMidiEffectDeviceBox
    | SpielwerkDeviceBox | WclapMidiEffectBox
    | DelayDeviceBox | RevampDeviceBox
    | ModularDeviceBox | UnknownAudioEffectDeviceBox
    | NeuralAmpDeviceBox | WclapDeviceBox
    | AudioSinkDeviceBox
    | WerkstattDeviceBox | AudioEffectCompositeBox | StereoCompositeBox | MidSideCompositeBox
    | FrequencySplitBox | AudioFxBundlerBox | MidiFxBundlerBox
    | EffectDeviceSchemaBox | EffectDevicePlaceholderBox
