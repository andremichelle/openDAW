import {BoxSchema, deprecated} from "@opendaw/lib-box-forge"
import {Pointers} from "@opendaw/studio-enums"
import {DeviceFactory} from "../../std/DeviceFactory"
import {ParameterPointerRules} from "../../std/Defaults"

// Editing lets the device panel open the chain
export const AudioFxBundlerBox: BoxSchema<Pointers> = DeviceFactory.createAudioEffect("AudioFxBundlerBox", {
    10: {type: "field", name: "audio-effects", pointerRules: {accepts: [Pointers.AudioEffectHost], mandatory: false}},
    11: {type: "float32", name: "mix", value: 1.0, constraints: "unipolar", unit: "%", deprecated}, // replaced by dry and wet before release
    12: {type: "field", name: "macros", pointerRules: {accepts: [Pointers.FxBundlerMacro], mandatory: false}},
    13: {type: "field", name: "input", pointerRules: {accepts: [Pointers.SideChain], mandatory: false}},
    14: {
        type: "float32", name: "dry", pointerRules: ParameterPointerRules,
        value: Number.NEGATIVE_INFINITY, constraints: "decibel", unit: "dB"
    },
    15: {
        type: "float32", name: "wet", pointerRules: ParameterPointerRules,
        value: 0.0, constraints: "decibel", unit: "dB"
    }
}, Pointers.Editing)
