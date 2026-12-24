import {KlangkreisVoice} from "./KlangkreisVoices"

type Labelled = readonly [path: string, label: string]

/** the knobs and what they are called */
export namespace KlangkreisKnobs {
    export const All: ReadonlyArray<Labelled> = [
        ["swell", "Anschwellen"], ["decay", "Ausklang"], ["breath", "Atem"], ["breathTime", "Atemzug"], ["beating", "Schweben"],
        ["pitch", "Tonhöhe"], ["mallet", "Klöppel"], ["waves", "Wellen"], ["reverb", "Hall"], ["volume", "Volumen"]
    ]
    export const ofVoice = ({tune, level, sing}: KlangkreisVoice): ReadonlyArray<Labelled> =>
        [[sing, "Singen"], [tune, "Stimmung"], [level, "Pegel"]]
}
