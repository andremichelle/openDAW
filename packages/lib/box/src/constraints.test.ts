import {describe, expect, it} from "vitest"
import {Constraints} from "./constraints"

describe("Constraints", () => {
    it("allows integers inside a range, a length, a value list and the named kinds", () => {
        expect(Constraints.allowsInt32({min: 0, max: 7}, 7)).toBe(true)
        expect(Constraints.allowsInt32({min: 0, max: 7}, 8)).toBe(false)
        expect(Constraints.allowsInt32({length: 5}, 4)).toBe(true)
        expect(Constraints.allowsInt32({length: 5}, 5)).toBe(false)
        expect(Constraints.allowsInt32({values: [1, 2, 4]}, 3)).toBe(false)
        expect(Constraints.allowsInt32("index", -1)).toBe(false)
        expect(Constraints.allowsInt32("positive", 0)).toBe(false)
        expect(Constraints.allowsInt32("any", -5)).toBe(true)
    })
    it("refuses what is no 32 bit integer", () => {
        expect(Constraints.allowsInt32("any", 1.5)).toBe(false)
        expect(Constraints.allowsInt32("any", Number.NaN)).toBe(false)
        expect(Constraints.allowsInt32("any", 2 ** 31)).toBe(false)
    })
    it("holds finite floats and silence in decibel", () => {
        expect(Constraints.holdsFloat32("unipolar", 0.5)).toBe(true)
        expect(Constraints.holdsFloat32("unipolar", Number.NaN)).toBe(false)
        expect(Constraints.holdsFloat32("unipolar", Number.NEGATIVE_INFINITY)).toBe(false)
        expect(Constraints.holdsFloat32("decibel", Number.NEGATIVE_INFINITY)).toBe(true)
        expect(Constraints.holdsFloat32({min: -72, mid: -12, max: 0, scaling: "decibel"}, Number.NEGATIVE_INFINITY)).toBe(true)
        expect(Constraints.holdsFloat32("any", Number.POSITIVE_INFINITY)).toBe(false)
    })
})
