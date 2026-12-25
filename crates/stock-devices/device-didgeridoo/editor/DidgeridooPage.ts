import type {PluginEditorContext} from "@opendaw/studio-adapters"
import type {DroneInstrument} from "../../synth-parts/editor/DronePage"
import {DidgeridooField} from "./DidgeridooField"
import {DidgeridooHelp} from "./DidgeridooHelp"
import {DidgeridooPicture} from "./DidgeridooPicture"
import {DidgeridooPlayer} from "./DidgeridooPlayer"

export namespace DidgeridooPage {
    export const create = (context: PluginEditorContext): DroneInstrument => ({
        name: "Didgeridoo",
        icon: "Tubular",
        base: 73.42,
        player: DidgeridooPlayer,
        knobs: [
            ["voice", "Knurren"], ["air", "Luft"], ["depth", "Rhythmus"], ["breath", "Atem"], ["breathTime", "Atemzug"],
            ["swell", "Beginn"], ["decay", "Ausklang"], ["pitch", "Tonhöhe"], ["reverb", "Hall"], ["volume", "Volumen"]
        ],
        groups: [
            {name: "Rhythmus", knobs: [["depth", "Stärke"]]},
            {name: "Stimme", knobs: [["voice", "Knurren"], ["air", "Luft"]]},
            {name: "Atem", knobs: [["breath", "Stärke"], ["breathTime", "Länge"], ["swell", "Beginn"], ["decay", "Ausklang"]]},
            {name: "Klang", knobs: [["pitch", "Tonhöhe"], ["reverb", "Hall"], ["volume", "Volumen"]]}
        ],
        choice: {path: "rhythm", names: DidgeridooField.Rhythms},
        help: DidgeridooHelp,
        picture: (machine, large) => DidgeridooPicture(context, machine, large)
    })
}
