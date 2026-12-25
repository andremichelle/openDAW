import type {PluginEditorContext} from "@opendaw/studio-adapters"
import type {DroneInstrument} from "../../synth-parts/editor/DronePage"
import {HandpanHelp} from "./HandpanHelp"
import {HandpanPicture} from "./HandpanPicture"
import {HandpanPlayer} from "./HandpanPlayer"
import {HandpanScales} from "./HandpanScales"

export namespace HandpanPage {
    export const create = (context: PluginEditorContext): DroneInstrument => ({
        name: "Handpan",
        icon: "Sun",
        base: HandpanScales.Base,
        player: HandpanPlayer,
        knobs: [
            ["touch", "Anschlag"], ["ring", "Nachklang"], ["shimmer", "Schimmern"], ["body", "Körper"], ["pace", "Tempo"],
            ["pitch", "Tonhöhe"], ["reverb", "Hall"], ["volume", "Volumen"]
        ],
        groups: [
            {name: "Hände", knobs: [["touch", "Anschlag"]]},
            {name: "Stahl", knobs: [["ring", "Nachklang"], ["shimmer", "Schimmern"], ["body", "Körper"]]},
            {name: "Von allein", knobs: [["pace", "Tempo"]]},
            {name: "Klang", knobs: [["pitch", "Tonhöhe"], ["reverb", "Hall"], ["volume", "Volumen"]]}
        ],
        choice: {path: "scale", names: HandpanScales.All.map(({name}) => name)},
        help: HandpanHelp,
        picture: (machine, large) => HandpanPicture(context, machine, large)
    })
}
