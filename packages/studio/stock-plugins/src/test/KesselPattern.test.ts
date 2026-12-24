import {describe, expect, it} from "vitest"
import {KesselPattern} from "../../../../../crates/stock-devices/device-kessel/editor/KesselPattern"

describe("KesselPattern", () => {
    it("writes one lane and leaves the others", () => {
        expect(KesselPattern.write(0b101, 1, true)).toBe(0b111)
        expect(KesselPattern.write(0b111, 0, false)).toBe(0b110)
        expect(KesselPattern.has(1 << 11, 11)).toBe(true)
    })
    it("plays a tap in at the nearest step and wraps", () => {
        expect(KesselPattern.nearestStep(119, 16)).toBe(0)
        expect(KesselPattern.nearestStep(121, 16)).toBe(1)
        expect(KesselPattern.nearestStep(3750, 16)).toBe(0)
    })
    it("reads every example with lanes it knows", () => {
        KesselPattern.Examples.forEach(({name, lanes}) => {
            expect(Object.values(lanes).every(lane => lane.length === 16), name).toBe(true)
            const hits = Object.values(lanes).join("").split("x").length - 1
            const bits = KesselPattern.parse({name, lanes}).join(",").split(",").reduce((sum, word) =>
                sum + Number(word).toString(2).split("1").length - 1, 0)
            expect(bits, name).toBe(hits)
        })
    })
})
