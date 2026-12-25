import type {PluginEditorContext} from "@opendaw/studio-adapters"
import type {DroneInstrument} from "../../synth-parts/editor/DronePage"
import {DidgeridooHelp} from "./DidgeridooHelp"
import {DidgeridooPicture} from "./DidgeridooPicture"
import {DidgeridooPlayer} from "./DidgeridooPlayer"

export namespace DidgeridooPage {
    export const Rhythms: ReadonlyArray<string> = ["Ohne Rhythmus", "Wellen", "Dreier", "Galopp", "Herzschlag", "Traumzeit"]
    // how many beats a cycle lasts
    export const Speeds: ReadonlyArray<string> = ["Sehr langsam", "Langsam", "Mittel", "Schnell", "Sehr schnell"]

    export const create = (context: PluginEditorContext): DroneInstrument => ({
        name: "Didgeridoo",
        icon: "Tubular",
        base: 73.42,
        player: DidgeridooPlayer,
        knobs: [
            ["voice", "Knurren"], ["air", "Luft"], ["depth", "Rhythmus"], ["breath", "Atem"], ["breathTime", "Atemzug"],
            ["swell", "Anschwellen"], ["decay", "Ausklang"], ["pitch", "Tonhöhe"], ["reverb", "Hall"], ["volume", "Volumen"]
        ],
        choices: [{path: "rhythm", names: Rhythms}, {path: "speed", names: Speeds}],
        help: DidgeridooHelp,
        picture: machine => DidgeridooPicture(context, machine)
    })
}
