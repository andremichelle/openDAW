import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {OpenDrumEditor} from "../../opendrum/opendrum/editor/OpenDrumEditor"

// openDrum Clap's controls area: the hit's picture and its sections
export default (context: PluginEditorContext): HTMLElement => OpenDrumEditor.create(context, {
    engine: "clap",
    sections: [
        {title: "HANDS", color: "orange", columns: [["hands", "gap", "last", "spread"]]},
        {title: "BURST", color: "yellow", columns: [["attack", "decay", "snap", "drive"]]},
        {title: "TONE", color: "purple", columns: [["tone", "resonance"]]},
        {title: "ROOM", color: "green", columns: [["room", "roomDecay", "tail"]]},
        {title: "PLAY", color: "cream", columns: [["volume", "panning", "velocity", "play"]]}
    ]
})
