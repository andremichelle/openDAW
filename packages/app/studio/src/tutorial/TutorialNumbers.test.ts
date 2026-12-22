import {describe, expect, it} from "vitest"
import {TutorialNumbers} from "./TutorialNumbers"

const numbersOf = (text: string): ReadonlyArray<string> =>
    TutorialNumbers.split(text).filter(({isNumber}) => isNumber).map(({text}) => text)

describe("TutorialNumbers", () => {
    it.each<[string, ReadonlyArray<string>]>([
        ["Double-click the yellow knob, type -3 and press Enter.", ["-3"]],
        ["Type -1.5, then 8.", ["-1.5", "8"]],
        ["Press the key 5.", ["5"]],
        ["A chord is a number from 1 to 7", ["1", "7"]],
        ["Choose 1/16.", ["1/16"]],
        ["Double-click to draw C3 (2 of 4).", ["2", "4"]],
        ["Drag \"KitInSpace 95 FullDrums\" to bar 1", ["1"]],
        ["No number here.", []],
        ["", []]
    ])("finds the numbers in '%s'", (text, numbers) => expect(numbersOf(text)).toEqual(numbers))

    it("keeps the whole text", () => {
        const text = "4 bars, \"Step 2\" and -12 dB"
        expect(TutorialNumbers.split(text).map(({text}) => text).join("")).toBe(text)
    })
})
