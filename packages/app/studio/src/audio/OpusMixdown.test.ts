import {afterEach, describe, expect, it, vi} from "vitest"
import {Errors, RuntimeNotifier} from "@opendaw/lib-std"
import {AudioData} from "@opendaw/lib-dsp"

// a lost connection while FFmpeg downloads is a notice, never a reported error (live error 532)
const load = vi.fn()
vi.mock("@opendaw/studio-core/FFmpegWorker", () => ({FFmpegWorker: {load}}))
vi.mock("@opendaw/studio-core", async importOriginal => ({
    ...await importOriginal<typeof import("@opendaw/studio-core")>(),
    OpusEncoder: {isSupported: async () => false, SampleRate: 48_000}
}))

if (typeof Reflect.get(globalThis, "AudioWorkletNode") === "undefined") {
    Reflect.set(globalThis, "AudioWorkletNode", class {})
}

const {OpusMixdown} = await import("./OpusMixdown")
const settings = {bitrate: 128_000, complexity: 10}
const audio = AudioData.create(48_000, 16, 2)

describe("OpusMixdown without a connection", () => {
    afterEach(() => vi.restoreAllMocks())
    it("aborts with a notice when FFmpeg cannot be fetched", async () => {
        load.mockRejectedValueOnce(new TypeError("Failed to fetch"))
        const notify = vi.spyOn(RuntimeNotifier, "notify").mockImplementation(() => {})
        const error = await OpusMixdown.encode(audio, settings, () => {}).then(() => null, reason => reason)
        expect(Errors.isAbort(error)).toBe(true)
        expect(notify).toHaveBeenCalledWith(expect.objectContaining({message: expect.stringContaining("connection")}))
    })
    it("still rejects with any other error", async () => {
        const broken = new Error("broken worker")
        load.mockRejectedValueOnce(broken)
        const error = await OpusMixdown.encode(audio, settings, () => {}).then(() => null, reason => reason)
        expect(error).toBe(broken)
    })
})
