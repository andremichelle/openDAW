import type {PluginEditorContext} from "@opendaw/studio-adapters"
import type {DroneInstrument} from "../../synth-parts/editor/DronePage"
import {ObertongesangHelp} from "./ObertongesangHelp"
import {ObertongesangPicture} from "./ObertongesangPicture"
import {ObertongesangPlayer} from "./ObertongesangPlayer"

export namespace ObertongesangPage {
    export const create = (context: PluginEditorContext): DroneInstrument => ({
        name: "Obertongesang",
        icon: "Vocoder",
        base: 130.81,
        player: ObertongesangPlayer,
        knobs: [
            ["press", "Pressen"], ["throat", "Untertöne"], ["focus", "Pfiff"], ["wander", "Wandern"], ["trill", "Galopp"],
            ["size", "Chor"], ["breath", "Atem"], ["pitch", "Tonhöhe"], ["reverb", "Hall"], ["volume", "Volumen"]
        ],
        groups: [
            {name: "Kehle", knobs: [["press", "Pressen"], ["throat", "Untertöne"], ["air", "Luft"]]},
            {name: "Mund", knobs: [["vowel", "u bis i"], ["open", "Öffnung"]]},
            {name: "Pfiff", knobs: [["wander", "Wandern"], ["trill", "Galopp"]]},
            {name: "Atem", knobs: [["breath", "Stärke"], ["breathTime", "Länge"], ["chant", "Om"], ["swell", "Beginn"], ["decay", "Ausklang"]]},
            {name: "Klang", knobs: [["pitch", "Tonhöhe"], ["size", "Chor"], ["reverb", "Hall"], ["volume", "Volumen"]]}
        ],
        help: ObertongesangHelp,
        picture: (machine, large) => ObertongesangPicture(context, machine, large)
    })
}
