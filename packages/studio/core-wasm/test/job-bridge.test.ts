// Worker jobs of device plugins (plans/opendaw-plugins.md, step 6): a device submits bytes, polls once per block and
// finds the result in the region it reserved. The worker side is lib-wasm-worker's runtime served over a port, with
// its test module (reverse, fail, trap).
import {describe, expect, it} from "vitest"
import {readFileSync} from "node:fs"
import {fileURLToPath} from "node:url"
import {Procedure} from "@opendaw/lib-std"
import {WasmProtocol, WasmRuntime} from "@opendaw/lib-wasm-worker"
import {ConnectJobWorker, JobBridges} from "../src/job-bridge"

const fixture = fileURLToPath(new URL("../../../lib/wasm-worker/src/fixture/test-module.b64", import.meta.url))
const module = new WebAssembly.Module(Buffer.from(readFileSync(fixture, "utf8").trim(), "base64"))

const serve: ConnectJobWorker = async (_boxType, index, port) => {
    if (index !== 0) {throw new Error("the plugin has no such worker")}
    const listeners: Array<Procedure<WasmProtocol.ToWorker>> = []
    new WasmRuntime({
        post: (message, transfer) => port.postMessage(message, transfer),
        listen: listener => listeners.push(listener)
    })
    port.onmessage = (event: MessageEvent<WasmProtocol.ToWorker>) => listeners.forEach(listener => listener(event.data))
    listeners.forEach(listener => listener({type: "init", module}))
}

const PENDING = -1
const FAILED = -2

type Host = {
    memory: WebAssembly.Memory
    bridges: JobBridges
    owner: { value: number }
    released: Array<number>
    reports: Array<string>
    submit: (method: string, input: ReadonlyArray<number>, output: number, capacity: number, worker?: number) => number
    poll: (job: number) => number
    bytes: (pointer: number, length: number) => Array<number>
}

const host = (connect: ConnectJobWorker = serve): Host => {
    const memory = new WebAssembly.Memory({initial: 1})
    const owner = {value: 64}
    const released: Array<number> = []
    const reports: Array<string> = []
    const bridges = new JobBridges(memory, connect, message => reports.push(message))
    bridges.attachEngine({job_owner: () => owner.value, jobs_take_released: () => released.pop() ?? 0})
    const imports = bridges.importsFor("TestDeviceBox")
    const submitImport = imports.host_job_submit
    const pollImport = imports.host_job_poll
    if (typeof submitImport !== "function" || typeof pollImport !== "function") {throw new Error("imports missing")}
    const submit = (method: string, input: ReadonlyArray<number>, output: number, capacity: number, worker = 0): number => {
        const view = new Uint8Array(memory.buffer)
        Array.from(method).forEach((char, index) => view[1024 + index] = char.charCodeAt(0))
        view.set(input, 2048)
        return submitImport(worker, 1024, method.length, 2048, input.length, output, capacity)
    }
    const poll = (job: number): number => pollImport(job)
    const bytes = (pointer: number, length: number) => Array.from(new Uint8Array(memory.buffer, pointer, length))
    return {memory, bridges, owner, released, reports, submit, poll, bytes}
}

describe("JobBridges", () => {
    it("copies the result into the reserved region when a poll reports it done", async () => {
        const {bridges, submit, poll, bytes} = host()
        const job = submit("reverse", [1, 2, 3, 4], 4096, 16)
        expect(job).toBeGreaterThan(0)
        expect(poll(job)).toBe(PENDING)
        await bridges.settled()
        expect(bytes(4096, 4)).toEqual([0, 0, 0, 0])
        expect(poll(job)).toBe(4)
        expect(bytes(4096, 4)).toEqual([4, 3, 2, 1])
        expect(poll(job)).toBe(FAILED)
    })

    it("runs jobs in the order they were submitted", async () => {
        const {bridges, submit, poll, bytes} = host()
        const first = submit("reverse", [1, 2], 4096, 2)
        const second = submit("reverse", [5, 6, 7], 4100, 3)
        await bridges.settled()
        expect(poll(second)).toBe(3)
        expect(poll(first)).toBe(2)
        expect(bytes(4096, 2)).toEqual([2, 1])
        expect(bytes(4100, 3)).toEqual([7, 6, 5])
    })

    it("fails a job whose result does not fit, and reports it", async () => {
        const {bridges, submit, poll, reports} = host()
        const job = submit("reverse", [1, 2, 3, 4], 4096, 2)
        await bridges.settled()
        expect(poll(job)).toBe(FAILED)
        expect(reports.length).toBe(1)
    })

    it("fails a job when the worker traps, the next job runs on a fresh instance", async () => {
        const {bridges, submit, poll, bytes} = host()
        const trapped = submit("trap", [], 4096, 4)
        const next = submit("reverse", [9, 8], 4096, 2)
        await bridges.settled()
        expect(poll(trapped)).toBe(FAILED)
        expect(poll(next)).toBe(2)
        expect(bytes(4096, 2)).toEqual([8, 9])
    })

    it("drops the jobs of a device instance that died, its region is never written", async () => {
        const {bridges, owner, released, submit, poll, bytes} = host()
        owner.value = 100
        const dead = submit("reverse", [1, 2], 4096, 2)
        owner.value = 200
        const alive = submit("reverse", [3, 4], 4200, 2)
        released.push(100)
        bridges.releaseDead()
        await bridges.settled()
        expect(poll(dead)).toBe(FAILED)
        expect(bytes(4096, 2)).toEqual([0, 0])
        expect(poll(alive)).toBe(2)
    })

    it("gives a new owner at the same state block its own job", async () => {
        const {bridges, owner, released, submit, poll} = host()
        owner.value = 100
        submit("reverse", [1], 4096, 1)
        released.push(100)
        const reborn = submit("reverse", [2], 4100, 1)
        await bridges.settled()
        expect(poll(reborn)).toBe(1)
    })

    it("refuses jobs for a worker the plugin does not have, and reports it", async () => {
        const {bridges, submit, poll, reports} = host()
        const job = submit("reverse", [1], 4096, 1, 3)
        await bridges.settled()
        expect(poll(job)).toBe(FAILED)
        expect(submit("reverse", [1], 4096, 1, 3)).toBe(0)
        expect(reports).toEqual(["worker TestDeviceBox#3 is not available: the plugin has no such worker"])
    })
})
