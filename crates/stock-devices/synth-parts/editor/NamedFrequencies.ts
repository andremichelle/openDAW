import type {Procedure} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"

/** a frequency many know by name, `hint` is what it traditionally stands for */
export type NamedFrequency = { readonly hertz: number, readonly hint: string }

export namespace NamedFrequencies {
    const Notes = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

    export const Solfeggio: ReadonlyArray<NamedFrequency> = [
        {hertz: 174, hint: "Geborgenheit"}, {hertz: 285, hint: "Erneuerung"}, {hertz: 396, hint: "Loslassen"},
        {hertz: 417, hint: "Veränderung"}, {hertz: 528, hint: "Liebe, Wandlung"}, {hertz: 639, hint: "Verbindung"},
        {hertz: 741, hint: "Klarheit"}, {hertz: 852, hint: "Intuition"}, {hertz: 963, hint: "Einheit"}
    ]
    export const Planets: ReadonlyArray<NamedFrequency> = [
        {hertz: 136.1, hint: "Erdenjahr, Om"}, {hertz: 194.18, hint: "Erdentag"}, {hertz: 172.06, hint: "Platonisches Jahr"},
        {hertz: 126.22, hint: "Sonne"}, {hertz: 210.42, hint: "Mond"}, {hertz: 141.27, hint: "Merkur"},
        {hertz: 221.23, hint: "Venus"}, {hertz: 144.72, hint: "Mars"}, {hertz: 183.58, hint: "Jupiter"},
        {hertz: 147.85, hint: "Saturn"}, {hertz: 207.36, hint: "Uranus"}, {hertz: 211.44, hint: "Neptun"}
    ]
    export const Concert: ReadonlyArray<NamedFrequency> = [{hertz: 432, hint: "„Naturton“ A"}, {hertz: 440, hint: "Kammerton A"}]

    export const print = (hertz: number): string => hertz < 1000 ? String(Math.round(hertz * 100) / 100) : hertz.toFixed(0)

    /** the nearest note, 440 Hz is A2 as in the piano roll */
    export const noteOf = (hertz: number): string => {
        const key = Math.round(69 + 12 * Math.log2(hertz / 440))
        return `${Notes[key % 12]}${Math.floor(key / 12) - 2}`
    }

    /** the menu to choose one */
    export const menu = (choose: Procedure<number>): ReadonlyArray<PluginEditorContext.MenuEntry> => {
        const list = (frequencies: ReadonlyArray<NamedFrequency>) => (): ReadonlyArray<PluginEditorContext.MenuEntry> =>
            frequencies.map(({hertz, hint}) => ({label: `${print(hertz)} Hz · ${hint}`, action: () => choose(hertz)}))
        return [
            {label: "Solfeggio", children: list(Solfeggio)},
            {label: "Planeten", children: list(Planets)},
            {label: "432 und 440 Hz", children: list(Concert)}
        ]
    }
}
