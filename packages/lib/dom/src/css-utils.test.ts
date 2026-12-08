import {describe, expect, it} from "vitest"
import {CssUtils} from "./css-utils"

describe("css-utils", () => {
    it("should compute the correct values", () => {
        expect(CssUtils.calc("(50% - 1em) * 2px", 512, 16)).toBe(480)
        expect(CssUtils.calc("50% - 0.0625em", 512, 16)).toBe(255)
        expect(CssUtils.calc("50% - 0.0625em - 1px", 512, 16)).toBe(254)
        expect(CssUtils.calc("50% - 0.0625em + 1px", 512, 16)).toBe(256)
        expect(CssUtils.calc(" 50%-.0625em+1px", 512, 16)).toBe(256)
    })
    it("should follow JavaScript's precedence and float results", () => {
        expect(CssUtils.calc("100% - 2em + 1.5px", 300, 16)).toBe(300 - 32 + 1.5)
        expect(CssUtils.calc("1em - 1px", 300, 13)).toBe(12)
        expect(CssUtils.calc("((10px + 2px) * 3px - 6px) / 4px", 0, 16)).toBe(7.5)
        expect(CssUtils.calc("10px - 2px * 3px", 0, 16)).toBe(4)
        expect(CssUtils.calc("33.3% - 0.1em", 1000, 16)).toBe(33.3 / 100.0 * 1000 - 0.1 * 16)
    })
    it("should reject what is no arithmetic", () => {
        expect(() => CssUtils.calc("(10px + 2px", 0, 16)).toThrow()
        expect(() => CssUtils.calc("10px 2px", 0, 16)).toThrow()
    })
})