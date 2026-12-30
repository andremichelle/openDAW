// Live error 1455: a thrown number reached the report as an error with an empty message.
import {describe, expect, it} from "vitest"
import {tryCatch} from "@opendaw/lib-std"
import {describeEngineTrap} from "../src/boot"
import {loadFullEngine} from "./helpers/load-full-engine"

describe("describeEngineTrap", () => {
    it("names a thrown value that is no error, and keeps a real error", async () => {
        const {engine, memory} = await loadFullEngine()
        const described = describeEngineTrap(engine, memory, 115424, () => {})
        expect(described).toBeInstanceOf(Error)
        expect(String(described)).toContain("115424")
        const error = new Error("real")
        expect(describeEngineTrap(engine, memory, error, () => {})).toBe(error)
    }, 60000)

    // Live errors 1363, 1364, 1454: "memory allocation of 57600 bytes failed" named neither the size of the
    // engine memory nor the engine function that asked for it, so the reports could not be traced.
    it("logs the engine memory and the wasm stack of a refused allocation, the message stays as it was", async () => {
        const memory = new WebAssembly.Memory({initial: 256, maximum: 1024})
        const {engine} = await loadFullEngine(48000, undefined, undefined, undefined, undefined, undefined, undefined, undefined, memory)
        const refused = 128 * 1024 * 1024
        const trap = tryCatch(() => engine.input_reserve(refused))
        expect(trap.status).toBe("failure")
        const logs: Array<string> = []
        const described = describeEngineTrap(engine, memory, trap.error, message => logs.push(message))
        expect(String(described)).toContain(`memory allocation of ${refused} bytes failed`)
        expect(String(described)).not.toContain("MB")
        expect(logs.length).toBe(1)
        expect(logs[0]).toContain(`memory ${(memory.buffer.byteLength / 0x100000).toFixed(1)} MB`)
        // the stack reaches down to the JS caller, so no wasm frame was cut off
        const frames = logs[0].split("\n").filter(line => line.includes("wasm://"))
        expect(frames.length).toBeGreaterThan(1)
        expect(logs[0]).toContain("describe-engine-trap.test")
    }, 60000)

    it("logs the memory for a trap without a panic message too", async () => {
        const {engine, memory} = await loadFullEngine()
        const logs: Array<string> = []
        describeEngineTrap(engine, memory, new Error("real"), message => logs.push(message))
        expect(logs.length).toBe(1)
        expect(logs[0]).toMatch(/memory \d+\.\d MB/)
        expect(logs[0]).toContain("real")
    }, 60000)
})
