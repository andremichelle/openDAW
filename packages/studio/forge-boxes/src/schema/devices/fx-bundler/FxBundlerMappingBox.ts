import {BoxSchema} from "@opendaw/lib-box-forge"
import {Pointers} from "@opendaw/studio-enums"
import {BipolarConstraints, IndexConstraints} from "../../std/Defaults"

// Offsets one parameter by `min + (max - min) * macro value`, in the parameter's normalized range.
export const FxBundlerMappingBox: BoxSchema<Pointers> = {
    type: "box",
    class: {
        name: "FxBundlerMappingBox",
        fields: {
            1: {type: "pointer", name: "macro", pointerType: Pointers.FxBundlerMapping, mandatory: true},
            2: {type: "pointer", name: "target", pointerType: Pointers.MacroMapping, mandatory: true},
            3: {type: "float32", name: "min", value: 0.0, ...BipolarConstraints},
            4: {type: "float32", name: "max", value: 0.5, ...BipolarConstraints},
            5: {type: "int32", name: "index", ...IndexConstraints}
        }
    }
}
