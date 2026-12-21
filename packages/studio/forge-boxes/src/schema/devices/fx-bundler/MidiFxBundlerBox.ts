import {BoxSchema} from "@opendaw/lib-box-forge"
import {Pointers} from "@opendaw/studio-enums"
import {DeviceFactory} from "../../std/DeviceFactory"

// key 11 stays free, the audio bundler's deprecated `mix`
export const MidiFxBundlerBox: BoxSchema<Pointers> = DeviceFactory.createMidiEffect("MidiFxBundlerBox", {
    10: {type: "field", name: "midi-effects", pointerRules: {accepts: [Pointers.MIDIEffectHost], mandatory: false}},
    12: {type: "field", name: "macros", pointerRules: {accepts: [Pointers.FxBundlerMacro], mandatory: false}}
}, Pointers.Editing)
