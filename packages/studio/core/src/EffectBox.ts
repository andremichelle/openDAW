import {EffectDevicePlaceholderBox, EffectDeviceSchemaBox} from "@opendaw/lib-box"
import {
    ArpeggioDeviceBox,
    AudioEffectCompositeBox,
    AudioSinkDeviceBox,
    StereoCompositeBox,
    MidSideCompositeBox,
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
   
    | ModularDeviceBox | UnknownAudioEffectDeviceBox
    | NeuralAmpDeviceBox | WclapDeviceBox
    | AudioSinkDeviceBox
    | WerkstattDeviceBox | AudioEffectCompositeBox | StereoCompositeBox | MidSideCompositeBox
    | FrequencySplitBox | AudioFxBundlerBox | MidiFxBundlerBox
    | EffectDeviceSchemaBox | EffectDevicePlaceholderBox
