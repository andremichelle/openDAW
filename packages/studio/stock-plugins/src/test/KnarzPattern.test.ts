import {describe, expect, it} from "vitest"
import {KnarzPattern} from "../../../../../crates/stock-devices/device-knarz/editor/KnarzPattern"

describe("KnarzPattern", () => {
    it("packs a note beside the bits of a step", () => {
        const word = KnarzPattern.withNote(KnarzPattern.Bits.on | KnarzPattern.Bits.slide, 39)
        expect(KnarzPattern.noteOf(word)).toBe(39)
        expect(KnarzPattern.has(word, KnarzPattern.Bits.slide)).toBe(true)
        expect(KnarzPattern.noteOf(KnarzPattern.withNote(word, 200))).toBe(87)
    })
    it("names notes by their key", () => {
        expect([0, 12, 15, 48].map(KnarzPattern.noteName)).toEqual(["A0", "A1", "C2", "A4"])
    })
    it("finds the sequence of a grouped oscillator", () => {
        expect([0, 1, 2].map(oscillator => KnarzPattern.laneOf(0, oscillator))).toEqual([0, 1, 2])
        expect([0, 1, 2].map(oscillator => KnarzPattern.laneOf(1, oscillator))).toEqual([0, 0, 2])
        expect([0, 1, 2].map(oscillator => KnarzPattern.laneOf(2, oscillator))).toEqual([0, 0, 0])
        expect([0, 1, 2].map(lane => KnarzPattern.isPlayed(1, lane))).toEqual([true, false, true])
    })
})
