import {clamp, int, isDefined} from "@opendaw/lib-std"

/** where the keys of two octaves lie */
export namespace BernsteinKeyboard {
    export const Whites = 15
    export const BlackHeight = 0.6
    const WhiteSteps: ReadonlyArray<int> = [0, 2, 4, 5, 7, 9, 11]
    // the black ones by the white one to their right
    const BlackSteps: Readonly<Record<int, int>> = {1: 1, 2: 3, 4: 6, 5: 8, 6: 10}

    export const isBlack = (key: int): boolean => !WhiteSteps.includes(key % 12)

    export const whiteKey = (index: int): int => Math.floor(index / 7) * 12 + WhiteSteps[index % 7]

    /** the black keys with the white one to their right */
    export const Blacks: ReadonlyArray<readonly [key: int, right: int]> = Array.from({length: Whites}, (_, index) => index)
        .filter(index => isDefined(BlackSteps[index % 7])).map(index => [Math.floor(index / 7) * 12 + BlackSteps[index % 7], index])

    /** the semitone from the lowest key at a place, both from 0 to 1 */
    export const keyAt = (x: number, y: number): int => {
        const at = clamp(x, 0, 0.9999) * Whites
        const near = Math.round(at)
        const black = Blacks.find(([_, right]) => right === near)
        return y < BlackHeight && isDefined(black) && Math.abs(at - near) < 0.3 ? black[0] : whiteKey(Math.floor(at))
    }
}
