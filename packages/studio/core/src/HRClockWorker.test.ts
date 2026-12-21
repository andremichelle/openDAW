// @vitest-environment node
import {afterAll, beforeAll, describe, expect, it, vi} from "vitest"
import {Worker as ThreadWorker} from "node:worker_threads"
import {Provider} from "@opendaw/lib-std"
import {HRClockWorker} from "./HRClockWorker"

const threads: Array<ThreadWorker> = []

// runs the browser worker source in a node thread: the source assigns a global onmessage, the shim feeds it
class NodeWorker {
    readonly #thread: ThreadWorker

    constructor(_url: string) {
        const source = `${HRClockWorker.Source}
require("node:worker_threads").parentPort.on("message", data => onmessage({data}))`
        this.#thread = new ThreadWorker(source, {eval: true})
        threads.push(this.#thread)
    }

    postMessage(data: unknown): void {this.#thread.postMessage(data)}
    terminate(): void {this.#thread.terminate().then()}
}

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

const until = async (predicate: Provider<boolean>, timeout: number = 2000): Promise<boolean> => {
    const end = Date.now() + timeout
    while (Date.now() < end) {
        if (predicate()) {return true}
        await sleep(1)
    }
    return predicate()
}

describe("HRClockWorker", () => {
    beforeAll(() => {
        vi.stubGlobal("navigator", {hardwareConcurrency: 8})
        vi.stubGlobal("Worker", NodeWorker)
    })
    afterAll(async () => {
        await Promise.all(threads.map(thread => thread.terminate()))
        vi.unstubAllGlobals()
    })
    it("spins epoch time while leased, writes 0 once released and never a stale time after (#652)", async () => {
        const clock = HRClockWorker.get()
        const now = new Float64Array(clock.sab, 0, 1)
        expect(now[0]).toBe(0.0)
        const first = clock.lease()
        expect(await until(() => now[0] > 0.0)).toBe(true)
        const t0 = now[0]
        expect(Math.abs(t0 - (performance.timeOrigin + performance.now()))).toBeLessThan(100)
        expect(await until(() => now[0] > t0)).toBe(true)
        first.terminate()
        expect(await until(() => now[0] === 0.0)).toBe(true)
        const stale: Array<number> = []
        const watchEnd = Date.now() + 300
        while (Date.now() < watchEnd) {
            if (now[0] !== 0.0) {stale.push(now[0])}
            await sleep(1)
        }
        expect(stale).toEqual([])
        const second = clock.lease()
        expect(await until(() => now[0] > 0.0)).toBe(true)
        expect(Math.abs(now[0] - (performance.timeOrigin + performance.now()))).toBeLessThan(100)
        second.terminate()
        expect(await until(() => now[0] === 0.0)).toBe(true)
        expect(threads.length).toBe(1)
    })
    it("keeps spinning while any lease is held, a double terminate counts once", async () => {
        const clock = HRClockWorker.get()
        const now = new Float64Array(clock.sab, 0, 1)
        const a = clock.lease()
        const b = clock.lease()
        expect(await until(() => now[0] > 0.0)).toBe(true)
        a.terminate()
        a.terminate()
        await sleep(50)
        const t0 = now[0]
        expect(t0).toBeGreaterThan(0.0)
        expect(await until(() => now[0] > t0)).toBe(true)
        b.terminate()
        expect(await until(() => now[0] === 0.0)).toBe(true)
        expect(threads.length).toBe(1)
    })
    it("a release and an immediate lease keep the clock running", async () => {
        const clock = HRClockWorker.get()
        const now = new Float64Array(clock.sab, 0, 1)
        for (let i = 0; i < 50; i++) {
            clock.lease().terminate()
        }
        const held = clock.lease()
        const after = performance.timeOrigin + performance.now()
        expect(await until(() => now[0] > after)).toBe(true)
        held.terminate()
        expect(await until(() => now[0] === 0.0)).toBe(true)
        expect(threads.length).toBe(1)
    })
})
