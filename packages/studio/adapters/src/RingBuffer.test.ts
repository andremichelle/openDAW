import {afterEach, describe, expect, it, vi} from "vitest"
import {RingBuffer} from "./RingBuffer"

// Live error 1450: a recording got no frame from the reader's worker and nothing told why.
describe("RingBuffer.reader", () => {
    afterEach(() => {
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
    })
    const setup = () => {
        const workers = new Array<EventTarget>()
        vi.stubGlobal("Worker", class extends EventTarget {
            constructor() {
                super()
                workers.push(this)
            }
            postMessage(): void {}
            terminate(): void {}
        })
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
        const config = {sab: new SharedArrayBuffer(8 + 128 * 4), numChunks: 1, numberOfChannels: 1, bufferSize: 128}
        const reader = RingBuffer.reader(config, () => {})
        return {worker: workers[0], warn, reader}
    }
    it("logs the message of an error thrown in the worker", () => {
        const {worker, warn, reader} = setup()
        worker.dispatchEvent(Object.assign(new Event("error"), {message: "Out of memory"}))
        expect(warn).toHaveBeenCalledExactlyOnceWith("[RingBuffer] reader worker failed", "Out of memory")
        reader.stop()
    })
    it("logs a worker that could not start, which carries no message", () => {
        const {worker, warn, reader} = setup()
        worker.dispatchEvent(new Event("error"))
        expect(warn).toHaveBeenCalledExactlyOnceWith("[RingBuffer] reader worker failed", "error")
        reader.stop()
    })
    it("logs frames that could not be decoded", () => {
        const {worker, warn, reader} = setup()
        worker.dispatchEvent(new Event("messageerror"))
        expect(warn).toHaveBeenCalledExactlyOnceWith("[RingBuffer] reader worker failed", "messageerror")
        reader.stop()
    })
})
