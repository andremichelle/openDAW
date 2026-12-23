import {describe, expect, it} from "vitest"
import {TutorialNumbers} from "./TutorialNumbers"

const numbersOf = (text: string): ReadonlyArray<string> =>
    TutorialNumbers.split(text).filter(({isNumber}) => isNumber).map(({text}) => text)

describe("TutorialNumbers", () => {
    it.each<[string, ReadonlyArray<string>]>([
        ["Double-click the yellow knob, type -3 and press Enter.", ["-3"]],
        ["Double-click the value of \"Osc 2\", type -1.5 and press Enter.", ["-1.5"]],
        ["Double-click the number above \"bpm\", type 100 and press Enter.", ["100"]],
        ["Double-click the value of \"Freq\", type 2 kHz and press Enter.", ["2 kHz"]],
        ["Double-click the value of \"Rate\", type 5.5 Hz and press Enter.", ["5.5 Hz"]],
        ["Press the key 5.", ["5"]],
        ["Click the chord in the orange frame and press the key 5.", ["5"]],
        ["Double-click the name \"Tape 2\", type 808 Kick and press Enter.", []],
        ["Choose 1/16.", []],
        ["Double-click in the orange frame to draw the kick (1 of 4).", []],
        ["Drag \"KitInSpace 95 FullDrums\" to bar 1", []],
        ["No number here.", []],
        ["", []]
    ])("finds the numbers to enter in '%s'", (text, numbers) => expect(numbersOf(text)).toEqual(numbers))

    it("keeps the whole text", () => {
        const text = "In bar 4, type -12 and press Enter."
        expect(TutorialNumbers.split(text).map(({text}) => text).join("")).toBe(text)
    })
})
