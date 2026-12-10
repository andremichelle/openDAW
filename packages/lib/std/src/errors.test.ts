import {describe, expect, it} from "vitest"
import {Errors} from "./errors"

describe("Errors.isNetwork", () => {
    it("recognises a lost connection in Chrome, Safari and Firefox", () => {
        expect(Errors.isNetwork(new TypeError("Failed to fetch"))).toBe(true)
        expect(Errors.isNetwork(new TypeError("Load failed"))).toBe(true)
        expect(Errors.isNetwork(new TypeError("NetworkError when attempting to fetch resource."))).toBe(true)
    })
    it("leaves other errors alone", () => {
        expect(Errors.isNetwork(new Error("Failed to fetch"))).toBe(false)
        expect(Errors.isNetwork(new TypeError("undefined is not a function"))).toBe(false)
        expect(Errors.isNetwork(new TypeError("Failed to fetch dynamically imported module: x.js"))).toBe(false)
        expect(Errors.isNetwork("Failed to fetch")).toBe(false)
        expect(Errors.isNetwork(undefined)).toBe(false)
    })
})
