import {BoxSchema} from "@opendaw/lib-box-forge"
import {Pointers} from "@opendaw/studio-enums"

// A plugin box type the project uses: loading resolves the plugin before the boxes, a missing one becomes a placeholder
// of its kind (plans/opendaw-plugins.md, step 4). One per box type, a plugin with inner boxes has several.
export const PluginRefBox: BoxSchema<Pointers> = {
    type: "box",
    class: {
        name: "PluginRefBox",
        fields: {
            1: {type: "pointer", name: "root", pointerType: Pointers.PluginRef, mandatory: true},
            2: {type: "string", name: "box-type"},
            3: {type: "string", name: "plugin-id"},
            4: {type: "string", name: "version"},
            5: {type: "string", name: "kind"} // instrument, audio-effect or midi-effect
        }
    }
}
