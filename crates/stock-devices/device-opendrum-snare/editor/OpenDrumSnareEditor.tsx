import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {OpenDrumEditor} from "../../opendrum/opendrum/editor/OpenDrumEditor"

// openDrum Snare's controls area: the hit's picture and its sections
export default (context: PluginEditorContext): HTMLElement => OpenDrumEditor.create(context, {
    engine: "snare",
    contour: now => ({pitch: now("pitch"), sweep: now("sweep")}),
    sections: [
        {title: "BODY", color: "orange", columns: [["tune", "ratio", "balance", "pitch"], ["sweep", "decay", "punch", "shape"]]},
        {title: "STRIKE", color: "yellow", columns: [["click", "tone", "skin", "drive"]]},
        {title: "NOISE", color: "green", columns: [["level", "wireDecay", "width", "curve"]]},
        {title: "PLAY", color: "cream", columns: [["volume", "panning", "velocity", "play"]]}
    ]
})
