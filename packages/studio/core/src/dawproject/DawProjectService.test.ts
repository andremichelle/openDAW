import {afterEach, beforeAll, beforeEach, describe, expect, it, vi} from "vitest"
import {isDefined, RuntimeNotification, RuntimeNotifier} from "@opendaw/lib-std"
import type {ProjectProfile} from "../project"
import {buildProject, silentSamples} from "./DawProject.test-helper"

if (!isDefined(Reflect.get(globalThis, "AudioWorkletNode"))) {
    Reflect.set(globalThis, "AudioWorkletNode", class {})
}

// Live error 1451: Chrome refused to write the picked file. The user was told, then the export threw the same error again.
describe("DawProjectService.exportDawproject", () => {
    const notices: Array<string> = []
    const infos: Array<string> = []
    beforeAll(() => RuntimeNotifier.install({
        info: ({headline}: RuntimeNotification.InfoRequest) => {
            infos.push(headline ?? "")
            return Promise.resolve()
        },
        approve: () => Promise.resolve(false),
        progress: () => ({terminate: () => {}}),
        notify: ({message}: {message: string}) => {notices.push(message)}
    } as unknown as RuntimeNotification.Notifier))
    beforeEach(() => {
        notices.length = 0
        infos.length = 0
        vi.spyOn(console, "warn").mockImplementation(() => {})
    })
    afterEach(() => {
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
    })
    const exportWith = async (showSaveFilePicker: () => Promise<unknown>) => {
        const {DawProjectService} = await import("./DawProjectService")
        vi.stubGlobal("window", {showSaveFilePicker})
        const profile = {
            project: {skeleton: buildProject(), sampleManager: silentSamples()}, meta: {name: "Test"}
        } as unknown as ProjectProfile
        return DawProjectService.exportDawproject(profile)
    }
    const pick = (close: () => Promise<void>) => () => Promise.resolve({
        name: "test.dawproject",
        createWritable: () => Promise.resolve({truncate: async () => {}, write: async () => {}, close})
    })
    it("tells the user once and does not throw when the file cannot be written", async () => {
        const error = new DOMException("the state had changed since it was read from disk", "InvalidStateError")
        await expect(exportWith(pick(() => Promise.reject(error)))).resolves.toBeUndefined()
        expect(notices).toEqual(["Could not save file."])
        expect(infos).toEqual([])
    })
    it("stays quiet when the picker is cancelled", async () => {
        await expect(exportWith(() => Promise.reject(new DOMException("cancel", "AbortError")))).resolves.toBeUndefined()
        expect(notices).toEqual([])
        expect(infos).toEqual([])
    })
    it("writes the file", async () => {
        const close = vi.fn(async () => {})
        await expect(exportWith(pick(close))).resolves.toBeUndefined()
        expect(close).toHaveBeenCalledOnce()
        expect(notices).toEqual([])
    })
})
