// Worker jobs of device plugins (plans/opendaw-plugins.md, step 6): a device submits bytes, polls once per block and
// finds the result in the region it reserved. Inputs arrive in two slices the host joins. The worker side is lib-wasm-worker's runtime served over a port, with
// its test module (reverse, fail, trap).
import {describe, expect, it, vi} from "vitest"
import {readFileSync} from "node:fs"
import {fileURLToPath} from "node:url"
import {Procedure} from "@opendaw/lib-std"
import {WasmProtocol, WasmRuntime} from "@opendaw/lib-wasm-worker"
import {JobBridges, RequestJobWorker} from "../src/job-bridge"

const fixture = fileURLToPath(new URL("../../../lib/wasm-worker/src/fixture/test-module.b64", import.meta.url))
const module = new WebAssembly.Module(Buffer.from(readFileSync(fixture, "utf8").trim(), "base64"))

// serves `port` with the test module as a plugin worker would
const serve = (port: MessagePort): void => {
    const listeners: Array<Procedure<WasmProtocol.ToWorker>> = []
    new WasmRuntime({
        post: (message, transfer) => port.postMessage(message, transfer),
        listen: listener => listeners.push(listener)
    })
    port.onmessage = (event: MessageEvent<WasmProtocol.ToWorker>) => listeners.forEach(listener => listener(event.data))
    listeners.forEach(listener => listener({type: "init", module}))
}

// answers a request later, as the main thread does: worker 0 exists, every other one does not
const answer = (bridges: () => JobBridges): RequestJobWorker => (boxType, index) => setTimeout(() => {
    if (index !== 0) {
        bridges().failed(boxType, index, "the plugin has no such worker")
        return
    }
    const channel = new MessageChannel()
    serve(channel.port1)
    bridges().connected(boxType, index, channel.port2)
}, 1)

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

const host = (request?: RequestJobWorker): Host => {
    const memory = new WebAssembly.Memory({initial: 1})
    const owner = {value: 64}
    const released: Array<number> = []
    const reports: Array<string> = []
    const bridges: JobBridges = new JobBridges(memory, request ?? answer(() => bridges), message => reports.push(message))
    bridges.attachEngine({job_owner: () => owner.value, jobs_take_released: () => released.pop() ?? 0})
    const imports = bridges.importsFor("TestDeviceBox")
    const submitImport = imports.host_job_submit
    const pollImport = imports.host_job_poll
    if (typeof submitImport !== "function" || typeof pollImport !== "function") {throw new Error("imports missing")}
    const submit = (method: string, input: ReadonlyArray<number>, output: number, capacity: number, worker = 0): number => {
        const view = new Uint8Array(memory.buffer)
        Array.from(method).forEach((char, index) => view[1024 + index] = char.charCodeAt(0))
        const split = Math.floor(input.length / 2)
        view.set(input.slice(0, split), 2048)
        view.set(input.slice(split), 3072)
        new Uint32Array(memory.buffer, 512, 4).set([2048, split, 3072, input.length - split])
        return Number(submitImport(worker, 1024, method.length, 512, 2, output, capacity))
    }
    const poll = (job: number): number => Number(pollImport(job))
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

    it("needs no MessageChannel where it runs, an audio worklet has none", async () => {
        const {bridges, submit, poll, bytes} = host()
        const channel = globalThis.MessageChannel
        Reflect.deleteProperty(globalThis, "MessageChannel")
        const job = submit("reverse", [1, 2, 3], 4096, 3)
        Reflect.set(globalThis, "MessageChannel", channel)
        expect(job).toBeGreaterThan(0)
        await new Promise(resolve => setTimeout(resolve, 10))
        await bridges.settled()
        expect(poll(job)).toBe(3)
        expect(bytes(4096, 3)).toEqual([3, 2, 1])
    })

    it("reports a failing request and refuses the jobs, nothing throws into the engine", () => {
        const {submit, poll, reports} = host(() => {throw new Error("no channel")})
        expect(submit("reverse", [1], 4096, 1)).toBe(0)
        expect(submit("reverse", [1], 4096, 1)).toBe(0)
        expect(poll(12345)).toBe(FAILED)
        expect(reports).toEqual(["worker TestDeviceBox#0 is not available: no channel"])
    })

    it("refuses jobs for a worker the plugin does not have, and reports it", async () => {
        const {bridges, submit, poll, reports} = host()
        const job = submit("reverse", [1], 4096, 1, 3)
        await bridges.settled()
        expect(poll(job)).toBe(FAILED)
        expect(submit("reverse", [1], 4096, 1, 3)).toBe(0)
        expect(reports).toEqual(["worker TestDeviceBox#3 is not available: the plugin has no such worker"])
    })
    it("fails a job waited on longer than the time limit and breaks its worker", async () => {
        vi.useFakeTimers()
        const {bridges, submit, poll, reports} = host(() => {})
        const job = submit("reverse", [1, 2, 3, 4], 4096, 16)
        const settled = bridges.settled()
        vi.advanceTimersByTime(60_000)
        await settled
        vi.useRealTimers()
        expect(poll(job)).toBe(FAILED)
        expect(submit("reverse", [1, 2], 4096, 16)).toBe(0)
        expect(reports.some(report => report.includes("longer than 60 s"))).toBe(true)
    })
    it("fails the running jobs of a worker that died after it connected", async () => {
        const {bridges, submit, poll} = host(() => {})
        const job = submit("reverse", [1, 2, 3, 4], 4096, 16)
        bridges.connected("TestDeviceBox", 0, new MessageChannel().port2)
        expect(poll(job)).toBe(PENDING)
        bridges.failed("TestDeviceBox", 0, "the worker failed")
        await bridges.settled()
        expect(poll(job)).toBe(FAILED)
    })
})
