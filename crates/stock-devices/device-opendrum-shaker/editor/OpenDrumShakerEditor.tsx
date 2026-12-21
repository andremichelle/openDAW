import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {OpenDrumEditor} from "../../opendrum/opendrum/editor/OpenDrumEditor"

export default (context: PluginEditorContext): HTMLElement => OpenDrumEditor.create(context, {
    engine: "shaker",
    sections: [
        {title: "SHAPE", color: "orange", columns: [["color", "attack", "decay", "curve"]]},
        {title: "PLAY", color: "cream", columns: [["volume", "panning", "velocity", "play"]]}
    ]
})
