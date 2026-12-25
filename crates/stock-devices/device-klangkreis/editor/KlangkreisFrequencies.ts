import {clamp, int} from "@opendaw/lib-std"
import {KlangkreisVoices} from "./KlangkreisVoices"

/** a frequency many know by name, `hint` is what it traditionally stands for */
export type KlangkreisFrequency = { readonly hertz: number, readonly hint: string }

/** tunes in semitones from and to frequencies, the voices in pure intervals around one of them */
export namespace KlangkreisFrequencies {
    // the intervals to the root, pure ones of a pentatonic scale, 0 for what has no pitch
    const Ratios: ReadonlyArray<number> = [1, 3 / 2, 5 / 2, 3, 10 / 3, 4, 1 / 2, 12, 1 / 2, 2, 0, 0, 4, 3 / 4]
    // the voices that can sound a root itself, those that do so anyway before the one that gives up its third
    const Roots: ReadonlyArray<int> = [6, 0, 5, 2, 7]
    const LowestRoot = 92.5
    const Reach = 12

    export const Lowest = 33
    export const Highest = 3136

    export const Solfeggio: ReadonlyArray<KlangkreisFrequency> = [
        {hertz: 174, hint: "Geborgenheit"}, {hertz: 285, hint: "Erneuerung"}, {hertz: 396, hint: "Loslassen"},
        {hertz: 417, hint: "Veränderung"}, {hertz: 528, hint: "Liebe, Wandlung"}, {hertz: 639, hint: "Verbindung"},
        {hertz: 741, hint: "Klarheit"}, {hertz: 852, hint: "Intuition"}, {hertz: 963, hint: "Einheit"}
    ]
    export const Planets: ReadonlyArray<KlangkreisFrequency> = [
        {hertz: 136.1, hint: "Erdenjahr, Om"}, {hertz: 194.18, hint: "Erdentag"}, {hertz: 172.06, hint: "Platonisches Jahr"},
        {hertz: 126.22, hint: "Sonne"}, {hertz: 210.42, hint: "Mond"}, {hertz: 141.27, hint: "Merkur"},
        {hertz: 221.23, hint: "Venus"}, {hertz: 144.72, hint: "Mars"}, {hertz: 183.58, hint: "Jupiter"},
        {hertz: 147.85, hint: "Saturn"}, {hertz: 207.36, hint: "Uranus"}, {hertz: 211.44, hint: "Neptun"}
    ]
    export const Concert: ReadonlyArray<KlangkreisFrequency> = [{hertz: 432, hint: "„Naturton“ A"}, {hertz: 440, hint: "Kammerton A"}]

    export const hertzOf = (voice: int, semitones: number): number => KlangkreisVoices.All[voice].hertz * 2 ** (semitones / 12)

    /** the semitones that take a voice to a frequency, further away it takes the nearest octave */
    export const tuneTo = (voice: int, hertz: number): number => {
        const semitones = Math.log2(hertz / KlangkreisVoices.All[voice].hertz) * 12
        return Math.abs(semitones) <= Reach ? semitones : semitones - Math.round(semitones / 12) * 12
    }

    /** whether a voice gets to a frequency itself and not only to an octave of it */
    export const reaches = (voice: int, hertz: number): boolean => Math.abs(Math.log2(hertz / KlangkreisVoices.All[voice].hertz) * 12) <= Reach

    /** the voice that sounds a frequency itself */
    export const rootVoice = (hertz: number): int => Roots.find(voice => voice !== 6 || hertz < 65.4 ? reaches(voice, hertz) : false) ?? 0

    /** the tunes of all, `voice` sounds `hertz` and the others fit */
    export const harmony = (hertz: number, voice: int = rootVoice(hertz)): ReadonlyArray<number> => {
        const root = hertz / 2 ** Math.floor(Math.log2(hertz / LowestRoot))
        return Ratios.map((ratio, index) => ratio === 0 ? 0 : clamp(tuneTo(index, index === voice ? hertz : root * ratio), -Reach, Reach))
    }

    export const print = (hertz: number): string => hertz < 1000 ? String(Math.round(hertz * 100) / 100) : hertz.toFixed(0)
}
