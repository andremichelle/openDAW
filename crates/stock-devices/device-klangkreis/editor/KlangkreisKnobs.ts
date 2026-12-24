import {KlangkreisVoice} from "./KlangkreisVoices"

type Labelled = readonly [path: string, label: string]

/** the knobs and what they are called */
export namespace KlangkreisKnobs {
    export const Sound: ReadonlyArray<Labelled> = [
        ["pitch", "Tonhöhe"], ["beating", "Schweben"], ["decay", "Ausklang"], ["mallet", "Klöppel"]
    ]
    export const Room: ReadonlyArray<Labelled> = [["reverb", "Hall"], ["human", "Frei"], ["volume", "Volumen"]]
    export const ofVoice = ({tune, level}: KlangkreisVoice): ReadonlyArray<Labelled> => [[tune, "Stimmung"], [level, "Pegel"]]
}
