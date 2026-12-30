// @vitest-environment jsdom
// plans/plugin-versions.md: a device copied in another tab loads its plugin version before it is pasted
import {describe, expect, it, vi} from "vitest"
import {Option, RuntimeNotifier} from "@opendaw/lib-std"
import {ClipboardEntry, ClipboardManager} from "./ClipboardManager"

describe("ClipboardManager.install", () => {
    const pasteWith = (prepare: Option<Promise<void>>) => {
        vi.spyOn(RuntimeNotifier, "notify").mockImplementation(() => {})
        vi.spyOn(console, "warn").mockImplementation(() => {})
        const element = document.createElement("div")
        document.body.appendChild(element)
        const pasted: Array<string> = []
        const subscription = ClipboardManager.install(element, {
            canCopy: () => false, canCut: () => false, canPaste: () => true, copy: () => Option.None, cut: () => Option.None,
            prepare: () => prepare, paste: ({type}: ClipboardEntry) => {pasted.push(type)}
        })
        const event = new Event("paste", {bubbles: true, cancelable: true})
        Object.defineProperty(event, "clipboardData", {value: {getData: () => ClipboardManager.encode({type: "devices", data: new ArrayBuffer(4)})}})
        document.dispatchEvent(event)
        subscription.terminate()
        return pasted
    }
    it("pastes at once when nothing has to load", () => expect(pasteWith(Option.None)).toEqual(["devices"]))
    it("waits for what has to load", async () => {
        const {promise, resolve} = Promise.withResolvers<void>()
        const pasted = pasteWith(Option.wrap(promise))
        expect(pasted).toEqual([])
        resolve()
        await vi.waitFor(() => expect(pasted).toEqual(["devices"]))
    })
    it("pastes even when it does not load", async () => {
        const pasted = pasteWith(Option.wrap(Promise.reject(new Error("offline"))))
        await vi.waitFor(() => expect(pasted).toEqual(["devices"]))
    })
})
