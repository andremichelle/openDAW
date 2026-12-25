// Issue 605: an offline render waits only for the loads in its `pending` set, so the lazy nam module load must
// be handed to the host's `track`. Awaiting what was tracked (no `settle()`) must leave the device processing.
import {describe, expect, it} from "vitest"
import * as path from "node:path"
import {createRequire} from "node:module"
import {readFileSync} from "node:fs"
import {UUID} from "@opendaw/lib-std"
import {NamBridges} from "../src/nam-bridge"

const fetchNamWasm = async (): Promise<ArrayBuffer> => {
    const bytes = readFileSync(createRequire(__filename).resolve("@opendaw/nam-wasm/nam.wasm"))
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

const UUID_PTR = 0
const JSON_PTR = 64
const FRAMES = 128
const IN_PTR = 1 << 20
const OUT_PTR = IN_PTR + FRAMES * 4

describe("nam bridge", () => {
    it("hands its module load to track, so awaiting the tracked loads leaves the model processing", async () => {
        const memory = new WebAssembly.Memory({initial: 64})
        const tracked: Array<Promise<unknown>> = []
        const bridges = new NamBridges(memory, fetchNamWasm, 48000, promise => tracked.push(promise))
        const imports = bridges.imports()
        new Uint8Array(memory.buffer, UUID_PTR, 16).set(UUID.generate())
        const handle = imports.host_nam_create(UUID_PTR) as number
        const json = new TextEncoder().encode(readFileSync(path.resolve(__dirname, "assets", "wavenet.nam"), "utf8"))
        new Uint8Array(memory.buffer, JSON_PTR, json.length).set(json)
        imports.host_nam_load(handle, JSON_PTR, json.length)
        const process = (): number => imports.host_nam_process(handle, IN_PTR, IN_PTR, OUT_PTR, OUT_PTR, FRAMES, 1) as number
        expect(process()).toBe(0)
        expect(tracked.length).toBe(1)
        await Promise.all(tracked)
        expect(process()).toBe(1)
    }, 60000)

    // Live error 1455: nam-wasm throws a bare number for a model it rejects, which stopped the whole engine.
    it("a rejected model leaves the device passing through, others and the next model play", async () => {
        const memory = new WebAssembly.Memory({initial: 64})
        const tracked: Array<Promise<unknown>> = []
        const rejected: Array<string> = []
        const bridges = new NamBridges(memory, fetchNamWasm, 48000, promise => tracked.push(promise), uuid => rejected.push(uuid))
        const imports = bridges.imports()
        const create = (uuid: UUID.Bytes): number => {
            new Uint8Array(memory.buffer, UUID_PTR, 16).set(uuid)
            return Number(imports.host_nam_create(UUID_PTR))
        }
        const load = (handle: number, text: string): void => {
            const bytes = new TextEncoder().encode(text)
            new Uint8Array(memory.buffer, JSON_PTR, bytes.length).set(bytes)
            imports.host_nam_load(handle, JSON_PTR, bytes.length)
        }
        const process = (handle: number) => imports.host_nam_process(handle, IN_PTR, IN_PTR, OUT_PTR, OUT_PTR, FRAMES, 1)
        const model = readFileSync(path.resolve(__dirname, "assets", "wavenet.nam"), "utf8")
        const [brokenUuid, workingUuid] = [UUID.generate(), UUID.generate()]
        const [broken, working] = [create(brokenUuid), create(workingUuid)]
        load(broken, "not a model")
        load(working, model)
        await Promise.all(tracked)
        expect(process(broken)).toBe(0)
        expect(process(working)).toBe(1)
        expect(rejected).toEqual([UUID.toString(brokenUuid)])
        load(broken, model)
        expect(process(broken)).toBe(1)
        load(broken, "{}")
        expect(process(broken)).toBe(0)
        load(broken, "{}")
        expect(rejected).toEqual([UUID.toString(brokenUuid), UUID.toString(brokenUuid)])
        load(broken, model)
        expect(process(broken)).toBe(1)
        expect(process(working)).toBe(1)
    }, 60000)
})
