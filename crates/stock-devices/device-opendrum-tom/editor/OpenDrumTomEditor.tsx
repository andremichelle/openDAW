import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {OpenDrumEditor} from "../../opendrum/opendrum/editor/OpenDrumEditor"

// openDrum Tom's controls area: the hit's picture and its sections
export default (context: PluginEditorContext): HTMLElement => OpenDrumEditor.create(context, {
    engine: "tom",
    contour: now => ({pitch: now("pitch"), sweep: now("sweep"), drift: now("drift")}),
    sections: [
        {title: "BODY", color: "orange", columns: [["tune", "pitch", "sweep", "drift"], ["decay", "punch", "shape", "drive"]]},
        {title: "LAYERS", color: "yellow", columns: [["sub", "ratio", "top", "length"]]},
        {title: "NOISE", color: "green", columns: [["noise", "noiseDecay", "color", "air"]]},
        {title: "PLAY", color: "cream", columns: [["volume", "panning", "velocity", "play"]]}
    ]
})
