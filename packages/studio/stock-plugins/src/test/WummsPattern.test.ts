import {describe, expect, it} from "vitest"
import {WummsExamples} from "../../../../../crates/stock-devices/device-wumms/editor/WummsExamples"
import {WummsPattern} from "../../../../../crates/stock-devices/device-wumms/editor/WummsPattern"

const {Bits} = WummsPattern

describe("WummsPattern", () => {
    it("keeps the flags beside the note", () => {
        const word = WummsPattern.withNote(Bits.on | Bits.slide, 13)
        expect(WummsPattern.noteOf(word)).toBe(13)
        expect(WummsPattern.has(word, Bits.slide)).toBe(true)
        expect(WummsPattern.withNote(word, 0)).toBe(Bits.on | Bits.slide)
        expect(WummsPattern.noteName(13)).toBe("A#+")
    })
    it("packs three knobs in a word and clears one alone", () => {
        const word = [0, 0.5, 1].reduce((word, unit, slot) => WummsPattern.packKnob(word, slot, unit), 0)
        expect(word).toBeGreaterThan(0)
        expect([0, 1, 2].map(slot => WummsPattern.unpackKnob(word, slot))).toEqual([0, 0.5, 1])
        expect(WummsPattern.unpackKnob(WummsPattern.packKnob(word, 1, null), 1)).toBeUndefined()
        expect(WummsPattern.unpackKnob(WummsPattern.packKnob(word, 1, null), 2)).toBe(1)
    })
    it("finds the nearest active step", () => {
        const all = new Array<number>(16).fill(0)
        expect(WummsPattern.nearest(119, all)).toBe(0)
        expect(WummsPattern.nearest(121, all)).toBe(1)
        expect(WummsPattern.nearest(3750, all)).toBe(0)
        expect(WummsPattern.nearest(240, [0, Bits.skipped, 0])).toBe(2)
        expect(WummsPattern.nearest(0, all.map(() => Bits.skipped))).toBeUndefined()
    })
    it("has examples of sixteen steps", () => WummsExamples.forEach(({name, steps, notes, slides, reversed, knobs}) => {
        expect(steps, name).toMatch(/^[xX.]{16}$/)
        expect([slides, reversed].every(lane => lane === undefined || lane.length === 16), name).toBe(true)
        expect(notes?.length ?? 16, name).toBe(16)
        expect(Object.keys(knobs).sort(), name).toEqual([...WummsPattern.Knobs].sort())
    }))
})
