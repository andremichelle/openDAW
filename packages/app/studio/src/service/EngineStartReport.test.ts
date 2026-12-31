import {describe, expect, it} from "vitest"
import {EngineStartReport} from "./EngineStartReport"

// Live errors 1460 to 1463 and many before: Chrome 144 on ChromeOS hands no processorOptions to a worklet
const agent = (version: string): string =>
    `Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Safari/537.36`

describe("EngineStartReport.isKnown", () => {
    it("knows lost options in Chrome 144", () => {
        expect(EngineStartReport.isKnown(true, agent("144.0.0.0"))).toBe(true)
        expect(EngineStartReport.isKnown(true, agent("144.0.7559.257"))).toBe(true)
    })
    it("still reports lost options in every other version", () => {
        ["143.0.0.0", "145.0.0.0", "14.0.0.0", "1440.0.0.0", "150.0.144.0"].forEach(version =>
            expect(EngineStartReport.isKnown(true, agent(version))).toBe(false))
        expect(EngineStartReport.isKnown(true, "Mozilla/5.0 (X11; Linux x86_64; rv:144.0) Gecko/20100101 Firefox/144.0")).toBe(false)
    })
    it("still reports any other start failure in Chrome 144", () => {
        expect(EngineStartReport.isKnown(false, agent("144.0.0.0"))).toBe(false)
    })
})
