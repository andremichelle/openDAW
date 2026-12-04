import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {OpenDrumEditor} from "../../opendrum/opendrum/editor/OpenDrumEditor"

// openDrum Kick's controls area: the hit's picture and its sections
export default (context: PluginEditorContext): HTMLElement => OpenDrumEditor.create(context, {
    engine: "kick",
    contour: now => ({pitch: now("pitch"), sweep: now("sweep"), drift: now("drift")}),
    sections: [
        {title: "BODY", color: "orange", columns: [["tune", "pitch", "sweep", "drift"], ["decay", "punch", "shape", "skin"]]},
        {title: "STRIKE", color: "yellow", columns: [["click", "tone", "noise", "drive"]]},
        {title: "RUMBLE", color: "purple", columns: [["rumble", "length", "duck", "bright"]]},
        {title: "PLAY", color: "cream", columns: [["volume", "panning", "velocity", "play"]]}
    ]
})
