import {BoxSchema} from "@opendaw/lib-box-forge"
import {Pointers} from "@opendaw/studio-enums"
import {IndexConstraints, UnipolarConstraints} from "../../std/Defaults"

// A macro knob of an FX Bundler. Its mappings offset parameters inside the bundler's chain.
export const FxBundlerMacroBox: BoxSchema<Pointers> = {
    type: "box",
    class: {
        name: "FxBundlerMacroBox",
        fields: {
            1: {type: "pointer", name: "bundler", pointerType: Pointers.FxBundlerMacro, mandatory: true},
            2: {type: "field", name: "mappings", pointerRules: {accepts: [Pointers.FxBundlerMapping], mandatory: false}},
            3: {type: "int32", name: "index", ...IndexConstraints},
            4: {type: "string", name: "label"},
            // only a macro of a bundler around this one maps onto it, so a macro never reaches itself
            5: {
                type: "float32", name: "value", value: 0.0, ...UnipolarConstraints,
                pointerRules: {
                    accepts: [Pointers.Modulation, Pointers.Automation, Pointers.MIDIControl, Pointers.MacroMapping],
                    mandatory: false
                }
            },
            6: {type: "boolean", name: "minimized", value: false}
        }
    },
    pointerRules: {accepts: [Pointers.Selection], mandatory: false}
}
