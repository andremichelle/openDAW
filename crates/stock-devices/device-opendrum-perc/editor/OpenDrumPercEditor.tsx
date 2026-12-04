import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {OpenDrumEditor} from "../../opendrum/opendrum/editor/OpenDrumEditor"

// openDrum Perc's controls area: the hit's picture and its sections
export default (context: PluginEditorContext): HTMLElement => OpenDrumEditor.create(context, {
    engine: "perc",
    contour: now => ({pitch: now("pitch"), sweep: now("sweep")}),
    sections: [
        {title: "FM", color: "orange", columns: [["tune", "ratio", "index", "bite"]]},
        {title: "SHAPE", color: "green", columns: [["pitch", "sweep", "decay", "curve"]]},
        {title: "GRIT", color: "purple", columns: [["noise", "drive"]]},
        {title: "PLAY", color: "cream", columns: [["volume", "panning", "velocity", "play"]]}
    ]
})
