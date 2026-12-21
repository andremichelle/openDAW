import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {OpenDrumEditor} from "../../opendrum/opendrum/editor/OpenDrumEditor"

export default (context: PluginEditorContext): HTMLElement => OpenDrumEditor.create(context, {
    engine: "cymbal",
    sections: [
        {title: "SHAPE", color: "orange", columns: [["tune", "tone", "attack", "decay"]]},
        {title: "PLAY", color: "cream", columns: [["volume", "panning", "velocity", "play"]]}
    ]
})
