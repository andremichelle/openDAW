import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {OpenDrumEditor} from "../../opendrum/opendrum/editor/OpenDrumEditor"

// openDrum Rim's controls area: the hit's picture and its sections
export default (context: PluginEditorContext): HTMLElement => OpenDrumEditor.create(context, {
    engine: "rim",
    sections: [
        {title: "TONES", color: "orange", columns: [["tune", "ratio", "balance", "ring"]]},
        {title: "HIGH", color: "yellow", columns: [["high", "highRatio", "ringHigh", "swell"]]},
        {title: "SHAPE", color: "green", columns: [["decay", "punch", "drive", "hard"]]},
        {title: "STRIKE", color: "purple", columns: [["click", "cut", "restart"]]},
        {title: "PLAY", color: "cream", columns: [["volume", "panning", "velocity", "play"]]}
    ]
})
