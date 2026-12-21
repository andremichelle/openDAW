// Euclid's clipboard entries keep the shape the studio's editor wrote, so lanes and patterns copied before paste
import {describe, expect, it} from "vitest"
import {UUID} from "@opendaw/lib-std"
import {EuclidClipboard} from "../../../../../crates/stock-devices/device-euclid/editor/EuclidClipboard"

const lane = [16, 4, 0, 6, 0, 0, 0, 0, 3, 0.5]
const row = [...lane, 1, 0]

describe("EuclidClipboard", () => {
    it("takes a lane of ten finite numbers only", () => {
        expect(EuclidClipboard.isLane(lane)).toBe(true)
        expect(EuclidClipboard.isLane(lane.slice(1))).toBe(false)
        expect(EuclidClipboard.isLane([...lane.slice(1), NaN])).toBe(false)
        expect(EuclidClipboard.isLane([...lane.slice(1), "1"])).toBe(false)
        expect(EuclidClipboard.isLane({0: 1})).toBe(false)
    })
    it("takes a pattern of rows with mute and solo and a groove uuid or none", () => {
        const groove = UUID.toString(UUID.generate())
        expect(EuclidClipboard.isPattern({rhythms: [row, row]})).toBe(true)
        expect(EuclidClipboard.isPattern({rhythms: [], groove})).toBe(true)
        expect(EuclidClipboard.isPattern({rhythms: [row], groove: null})).toBe(true)
        expect(EuclidClipboard.isPattern({rhythms: [row], groove: "no-uuid"})).toBe(false)
        expect(EuclidClipboard.isPattern({rhythms: [lane]})).toBe(false)
        expect(EuclidClipboard.isPattern({rhythms: row})).toBe(false)
        expect(EuclidClipboard.isPattern([row])).toBe(false)
    })
    it("compares shapes of records, nested arrays and plain values", () => {
        expect(EuclidClipboard.sameShape({a: [1, 2], b: "x"}, {a: [3, 4], b: "y", c: 1})).toBe(true)
        expect(EuclidClipboard.sameShape({a: [1, 2]}, {a: [3]})).toBe(false)
        expect(EuclidClipboard.sameShape({a: 1}, [1])).toBe(false)
        expect(EuclidClipboard.sameShape(undefined, null)).toBe(true)
        expect(EuclidClipboard.sameShape(undefined, 0)).toBe(false)
        expect(EuclidClipboard.sameShape(true, false)).toBe(true)
        expect(EuclidClipboard.sameShape(true, 1)).toBe(false)
    })
})
