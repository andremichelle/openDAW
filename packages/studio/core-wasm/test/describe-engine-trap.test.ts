// Live error 1455: a thrown number reached the report as an error with an empty message.
import {describe, expect, it} from "vitest"
import {describeEngineTrap} from "../src/boot"
import {loadFullEngine} from "./helpers/load-full-engine"

describe("describeEngineTrap", () => {
    it("names a thrown value that is no error, and keeps a real error", async () => {
        const {engine, memory} = await loadFullEngine()
        const described = describeEngineTrap(engine, memory, 115424)
        expect(described).toBeInstanceOf(Error)
        expect(String(described)).toContain("115424")
        const error = new Error("real")
        expect(describeEngineTrap(engine, memory, error)).toBe(error)
    }, 60000)
})
