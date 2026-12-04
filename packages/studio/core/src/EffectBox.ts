import {EffectDevicePlaceholderBox, EffectDeviceSchemaBox} from "@opendaw/lib-box"
import {
    AudioEffectCompositeBox,
    AudioSinkDeviceBox,
    StereoCompositeBox,
    MidSideCompositeBox,
    ModularDeviceBox,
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
    | UnknownMidiEffectDeviceBox
    | SpielwerkDeviceBox | WclapMidiEffectBox
   
    | ModularDeviceBox | UnknownAudioEffectDeviceBox
    | WclapDeviceBox
    | AudioSinkDeviceBox
    | WerkstattDeviceBox | AudioEffectCompositeBox | StereoCompositeBox | MidSideCompositeBox
    | FrequencySplitBox | AudioFxBundlerBox | MidiFxBundlerBox
    | EffectDeviceSchemaBox | EffectDevicePlaceholderBox
