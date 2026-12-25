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
            ["focus", "Oberton"], ["wander", "Wandern"], ["chant", "Om"], ["size", "Chor"], ["throat", "Kehle"],
            ["breath", "Atem"], ["breathTime", "Atemzug"], ["pitch", "Tonhöhe"], ["reverb", "Hall"], ["volume", "Volumen"],
            ["air", "Luft"], ["swell", "Anschwellen"], ["decay", "Ausklang"]
        ],
        choices: [],
        help: ObertongesangHelp,
        picture: machine => ObertongesangPicture(context, machine)
    })
}
