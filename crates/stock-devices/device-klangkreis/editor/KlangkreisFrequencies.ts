import {clamp, int} from "@opendaw/lib-std"
import {KlangkreisVoices} from "./KlangkreisVoices"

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
}
