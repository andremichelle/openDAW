import {describe, expect, it} from "vitest"
import {SchnipselExamples} from "../../../../../crates/stock-devices/device-schnipsel/editor/SchnipselExamples"
import {SchnipselPattern} from "../../../../../crates/stock-devices/device-schnipsel/editor/SchnipselPattern"

describe("SchnipselPattern", () => {
    it("writes a movement over the one of the same part, step and knob", () => {
        const first = SchnipselPattern.packMove(9, 15, 10, 1)
        const words = [SchnipselPattern.packMove(0, 0, 0, 0), first, 0]
        expect(words[0]).not.toBe(0)
        expect(SchnipselPattern.partOfMove(first)).toBe(9)
        expect(SchnipselPattern.placeOf(words, SchnipselPattern.packMove(9, 15, 10, 0.5))).toBe(1)
        expect(SchnipselPattern.placeOf(words, SchnipselPattern.packMove(9, 14, 10, 0.5))).toBe(2)
        expect(SchnipselPattern.placeOf([first], SchnipselPattern.packMove(9, 14, 10, 0.5))).toBe(-1)
    })
    it("packs three values in a word", () => {
        const word = [1, 1023, 512].reduce((word, bits, slot) => SchnipselPattern.packValue(word, slot, bits), 0)
        expect([0, 1, 2].map(slot => SchnipselPattern.unpackValue(word, slot))).toEqual([1, 1023, 512])
        expect(SchnipselPattern.unpackValue(SchnipselPattern.packValue(word, 1, null), 1)).toBe(0)
    })
    it("packs every sample beside its switches", () => {
        expect(SchnipselPattern.packSource(0, [false, false, false])).toBe(1)
        expect(SchnipselPattern.packSource(150, [true, false, true])).toBe(151 | 0b101 << 16)
    })
    it("finds the nearest active step", () => {
        expect(SchnipselPattern.nearest(121, 0)).toBe(1)
        expect(SchnipselPattern.nearest(3750, 0)).toBe(0)
        expect(SchnipselPattern.nearest(240, 0b10)).toBe(2)
        expect(SchnipselPattern.nearest(0, 0xffff)).toBeUndefined()
    })
    it("has examples of ten parts and sixteen steps", () => SchnipselExamples.forEach(({name, parts}) => {
        expect(parts.length, name).toBe(SchnipselPattern.Parts)
        parts.forEach(({sample, steps, knobs, switches}) => {
            expect(steps, name).toMatch(/^[x.]{16}$/)
            expect(sample >= 1 && sample <= 150, name).toBe(true)
            expect(Object.keys(knobs ?? {}).every(knob => SchnipselPattern.Knobs.includes(knob)), name).toBe(true)
            expect((switches ?? []).every(name => ["Reverse", "Loop", "Reverb"].includes(name)), name).toBe(true)
        })
    }))
})
