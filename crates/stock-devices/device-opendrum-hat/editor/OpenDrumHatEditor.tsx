import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {OpenDrumEditor} from "../../opendrum/opendrum/editor/OpenDrumEditor"

// openDrum Hat's controls area: the hit's picture and its sections
export default (context: PluginEditorContext): HTMLElement => OpenDrumEditor.create(context, {
    engine: "hat",
    sections: [
        {title: "SOURCE", color: "orange", columns: [["tune", "color"]]},
        {title: "CHARACTER", color: "purple", columns: [["spread", "ring", "reso", "curve"]]},
        {title: "SHAPE", color: "green", columns: [["hold", "decay"]]},
        {title: "PLAY", color: "cream", columns: [["volume", "panning", "velocity", "play"]]}
    ]
})
