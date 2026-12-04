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
    UnknownAudioEffectDeviceBox,
    UnknownMidiEffectDeviceBox,
    SpielwerkDeviceBox,
    WerkstattDeviceBox,
    FrequencySplitBox,
    AudioFxBundlerBox,
    MidiFxBundlerBox
} from "@opendaw/studio-boxes"

export type EffectBox =
    | ArpeggioDeviceBox | UnknownMidiEffectDeviceBox
    | SpielwerkDeviceBox | WclapMidiEffectBox
    | DelayDeviceBox
    | ModularDeviceBox | UnknownAudioEffectDeviceBox
    | NeuralAmpDeviceBox | WclapDeviceBox
    | AudioSinkDeviceBox
    | WerkstattDeviceBox | AudioEffectCompositeBox | StereoCompositeBox | MidSideCompositeBox
    | FrequencySplitBox | AudioFxBundlerBox | MidiFxBundlerBox
    | EffectDeviceSchemaBox | EffectDevicePlaceholderBox
