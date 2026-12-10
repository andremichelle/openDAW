import {afterEach, describe, expect, it, vi} from "vitest"
import {Errors} from "@opendaw/lib-std"
import {AudioDevices} from "./AudioDevices"

// Live error 1401: Safari 18 on a Mac offered no navigator.mediaDevices, opening an audio input threw a TypeError
describe("AudioDevices without navigator.mediaDevices", () => {
    afterEach(() => vi.unstubAllGlobals())
    const stubNoMediaDevices = () => vi.stubGlobal("navigator", {...navigator, mediaDevices: undefined})
    it("requestStream rejects with a warning, not a TypeError", async () => {
        stubNoMediaDevices()
        const error = await AudioDevices.requestStream({}).then(() => null, reason => reason)
        expect(error).toBeInstanceOf(Errors.Warning)
    })
    it("requestPermission rejects with a warning, not a TypeError", async () => {
        stubNoMediaDevices()
        const error = await AudioDevices.requestPermission().then(() => null, reason => reason)
        expect(error).toBeInstanceOf(Errors.Warning)
    })
    it("updateInputList lists no inputs", async () => {
        stubNoMediaDevices()
        await AudioDevices.updateInputList()
        expect(AudioDevices.inputs).toEqual([])
        expect(AudioDevices.available).toBe(false)
    })
})
