import {int, Optional} from "@opendaw/lib-std"

/** two rows of keys as on a small keyboard from F to E: fourteen white ones, then ten black ones */
export namespace ZappelKeys {
    export const Whites = 14
    export const Blacks = 10
    export const Count = Whites + Blacks
    /** the white key each black one is to the right of */
    export const BlackAfter: ReadonlyArray<int> = [0, 1, 2, 4, 5, 7, 8, 9, 11, 12]
    /** in semitones from C */
    const Tones: ReadonlyArray<int> = [-7, -5, -3, -1, 0, 2, 4, 5, 7, 9, 11, 12, 14, 16, -6, -4, -2, 1, 3, 6, 8, 10, 13, 15]
    export const toneOf = (key: int): int => Tones[key]
    export const blackOf = (key: int): int => key - Whites

    /** the key at a place from 0 to 1, the black row is above the white one */
    export const keyAt = (x: number, y: number): Optional<int> => {
        if (x < 0 || x >= 1 || y < 0 || y >= 1) {return undefined}
        if (y >= 0.5) {return Math.floor(x * Whites)}
        const black = BlackAfter.findIndex(after => Math.abs(x * Whites - after - 1) <= 0.5)
        return black < 0 ? undefined : Whites + black
    }
}
