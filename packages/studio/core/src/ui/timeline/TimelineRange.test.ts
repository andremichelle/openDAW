import {describe, expect, it} from "vitest"
import {TimelineRange} from "./TimelineRange"

describe("TimelineRange.resizeUnits", () => {
    const create = () => {
        const range = new TimelineRange()
        range.width = 1000
        range.maxUnits = 1000
        range.showUnitInterval(200, 400)
        return range
    }
    it("keeps the visible units when growing", () => {
        const range = create()
        range.resizeUnits(5000)
        expect(range.maxUnits).toBe(5000)
        expect(range.unitMin).toBeCloseTo(200, 9)
        expect(range.unitMax).toBeCloseTo(400, 9)
    })
    it("keeps the visible units when shrinking to the view", () => {
        const range = create()
        range.resizeUnits(400)
        expect(range.unitMin).toBeCloseTo(200, 9)
        expect(range.unitMax).toBeCloseTo(400, 9)
        expect(range.max).toBeCloseTo(1.0, 12)
    })
    it("does nothing for the same size", () => {
        const range = create()
        const notified = {count: 0}
        range.subscribe(() => notified.count++)
        range.resizeUnits(1000)
        expect(notified.count).toBe(0)
    })
    it("follows the view past an open end and keeps the thumb at the end", () => {
        const range = create()
        range.openEndAt(1000)
        const extents: Array<number> = []
        range.moveUnitTo(800)
        expect(range.maxUnits).toBe(1000)
        for (let step = 0; step < 100; step++) {
            range.moveUnitBy(50)
            extents.push(range.maxUnits)
            expect(range.max).toBeCloseTo(1.0, 9)
        }
        expect(range.unitMax).toBeCloseTo(1000 + 100 * 50, 6)
        expect(range.unitRange).toBeCloseTo(200, 6)
        extents.slice(1).forEach((extent, index) => expect(extent - extents[index]).toBeCloseTo(50, 6))
    })
    it("shrinks back to the base when the view returns", () => {
        const range = create()
        range.openEndAt(1000)
        range.moveUnitBy(3000)
        range.moveUnitTo(0)
        expect(range.maxUnits).toBe(1000)
        expect(range.unitMin).toBeCloseTo(0, 9)
        expect(range.unitMax).toBeCloseTo(200, 9)
    })
    it("zooms out no further than the extent", () => {
        const range = create()
        range.openEndAt(1000)
        for (let step = 0; step < 50; step++) {range.scaleBy(0.1, range.max)}
        expect(range.maxUnits).toBe(1000)
        expect(range.unitMax).toBeLessThanOrEqual(1000 + 1e-6)
    })
    it("closes the end back into the range", () => {
        const range = create()
        range.openEndAt(1000)
        range.moveUnitBy(3000)
        range.closeEnd()
        expect(range.max).toBeLessThanOrEqual(1.0)
    })
    it("differs from maxUnits, which keeps the normalized view", () => {
        const range = create()
        range.maxUnits = 2000
        expect(range.unitMin).toBeCloseTo(400, 9)
    })
})
