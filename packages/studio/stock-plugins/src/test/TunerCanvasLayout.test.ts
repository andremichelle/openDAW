import {describe, expect, it} from "vitest"
import {TunerCanvasLayout} from "../../../../../crates/stock-devices/device-tuner/editor/TunerCanvasLayout"

describe("tuner display proportions", () => {
    it("centers zero on the meter and bounds markers to the scale", () => {
        const frame = TunerCanvasLayout.fit(480, 210)
        expect(TunerCanvasLayout.meterX(frame, -50)).toBeCloseTo(12)
        expect(TunerCanvasLayout.meterX(frame, 0)).toBe(240)
        expect(TunerCanvasLayout.meterX(frame, 50)).toBeCloseTo(468)
        expect(TunerCanvasLayout.meterX(frame, -100)).toBeCloseTo(12)
        expect(TunerCanvasLayout.meterX(frame, 100)).toBeCloseTo(468)
    })
    it("uses the full canvas width and centers the drawing vertically", () => {
        for (const [width, height] of [[376, 132], [328, 148], [480, 300], [656, 296], [960, 480]]) {
            const frame = TunerCanvasLayout.fit(width, height)
            expect(frame.scale).toBeGreaterThan(0)
            expect(frame.y).toBeGreaterThanOrEqual(0)
            expect(frame.right * frame.scale).toBeCloseTo(width)
            expect(210 * frame.scale + 2 * frame.y).toBeCloseTo(height)
            expect(frame.keyLeft + 44).toBeCloseTo(frame.right)
            expect(frame.historyRight).toBeLessThan(frame.keyLeft)
        }
    })
    it("sizes text in css pixels on any display density", () => {
        for (const ratio of [1, 2, 3]) {
            const frame = TunerCanvasLayout.fit(328 * ratio, 132 * ratio, ratio)
            expect(frame.labelFont * frame.scale / ratio).toBeCloseTo(9)
            expect(frame.keyFont * frame.scale / ratio).toBeCloseTo(9)
            expect(frame.readoutFont * frame.scale / ratio).toBeCloseTo(9)
        }
    })
    it("draws 13px rows in the default range, taller when zoomed in, never shorter", () => {
        for (const ratio of [1, 2]) {
            const frame = TunerCanvasLayout.fit(328 * ratio, 132 * ratio, ratio)
            const rowPixels = (span: number) => 180 / TunerCanvasLayout.visibleSpan(frame, span) / frame.pixel
            expect(rowPixels(6)).toBeCloseTo(13)
            expect(rowPixels(3)).toBeCloseTo(26)
            expect(rowPixels(24)).toBeCloseTo(13)
        }
    })
})
