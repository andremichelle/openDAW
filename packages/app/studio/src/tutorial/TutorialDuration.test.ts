import {describe, expect, it} from "vitest"
import {Tutorial, TutorialStep} from "./Tutorial"
import {TutorialDuration} from "./TutorialDuration"

const tutorialOf = (steps: ReadonlyArray<TutorialStep>): Tutorial =>
    ({version: 1, name: "Test", closing: "Done.", chapters: [{headline: "Part", steps}]})
const listen: TutorialStep = {text: "Hear it.", action: {type: "listen"}}

describe("TutorialDuration", () => {
    it("is never shorter than five minutes and comes in steps of five", () => {
        expect(TutorialDuration.minutesOf(tutorialOf([listen]))).toBe(5)
        expect(TutorialDuration.minutesOf(tutorialOf(Array.from({length: 40}, () => listen)))).toBe(10)
    })

    it("grows with the notes to draw", () => {
        const draw = (count: number): TutorialStep => ({
            text: "Draw.", action: {
                type: "draw-notes", region: "beat",
                notes: Array.from({length: count}, (_, index) => ({pitch: 60, position: index * 240, duration: 240}))
            }
        })
        expect(TutorialDuration.minutesOf(tutorialOf([draw(4)]))).toBe(5)
        expect(TutorialDuration.minutesOf(tutorialOf([draw(100)]))).toBe(15)
    })
})
