import {afterEach, describe, expect, it, vi} from "vitest"
import {RuntimeNotifier} from "@opendaw/lib-std"
import {Clipboard} from "./clipboard"

const stubClipboard = (writeText: (text: string) => Promise<void>) => vi.stubGlobal("navigator", {clipboard: {writeText}})

describe("Clipboard.tryWriteText", () => {
    afterEach(() => {
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
    })
    it("reports true and stays quiet when the text was written", async () => {
        const writeText = vi.fn(() => Promise.resolve())
        const info = vi.spyOn(RuntimeNotifier, "info").mockResolvedValue()
        stubClipboard(writeText)
        expect(await Clipboard.tryWriteText("hello")).toBe(true)
        expect(writeText).toHaveBeenCalledWith("hello")
        expect(info).not.toHaveBeenCalled()
    })
    it("reports false and tells the user when the browser refuses", async () => {
        const info = vi.spyOn(RuntimeNotifier, "info").mockResolvedValue()
        stubClipboard(() => Promise.reject(new Error("NotAllowedError")))
        expect(await Clipboard.tryWriteText("hello")).toBe(false)
        expect(info).toHaveBeenCalledOnce()
    })
    it("keeps writeText resolving when the browser refuses", async () => {
        const info = vi.spyOn(RuntimeNotifier, "info").mockResolvedValue()
        stubClipboard(() => Promise.reject(new Error("NotAllowedError")))
        await expect(Clipboard.writeText("hello")).resolves.toBeUndefined()
        expect(info).toHaveBeenCalledOnce()
    })
})
