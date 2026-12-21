import {describe, expect, it} from "vitest"
import {PluginSandbox} from "./PluginSandbox"

describe("PluginSandbox.unshare", () => {
    it("copies shared memory into plain buffers and keeps everything else", () => {
        const shared = new Float32Array(new SharedArrayBuffer(16))
        shared.set([1, 2, 3, 4])
        const plain = new ArrayBuffer(4)
        const checksum = new Int8Array([1, 2])
        const message = {args: [{frames: [shared], numberOfFrames: 4}, plain, checksum, "text", 3, null], buffer: shared.buffer}
        const copied = PluginSandbox.unshare(message)
        const sharedEverywhere = JSON.stringify(copied, (_key, value: unknown) =>
            value instanceof SharedArrayBuffer || (ArrayBuffer.isView(value) && value.buffer instanceof SharedArrayBuffer) ? "SHARED" : value)
        expect(sharedEverywhere).not.toContain("SHARED")
        expect(copied).toEqual({args: [{frames: [new Float32Array([1, 2, 3, 4])], numberOfFrames: 4}, plain, checksum, "text", 3, null],
            buffer: expect.any(ArrayBuffer)})
        const [first, second, third] = Reflect.get(Object(copied), "args")
        expect(first.frames[0]).toBeInstanceOf(Float32Array)
        expect(first.frames[0].buffer).not.toBeInstanceOf(SharedArrayBuffer)
        expect(second).toBe(plain)
        expect(third).toBe(checksum)
        shared[0] = 9
        expect(first.frames[0][0]).toBe(1)
    })
    it("runs as its source text", () => {
        const unshare: unknown = new Function(`return ${PluginSandbox.unshare.toString()}`)()
        expect(typeof unshare).toBe("function")
        const copied = Reflect.apply(Function.prototype.call, unshare, [undefined, [new Uint8Array(new SharedArrayBuffer(2))]])
        expect(copied[0].buffer).toBeInstanceOf(ArrayBuffer)
    })
})
