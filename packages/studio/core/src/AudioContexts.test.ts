import {afterEach, beforeEach, describe, expect, it, vi} from "vitest"
import {AudioContexts} from "./AudioContexts"

describe("AudioContexts.recoverSlowClock", () => {
    beforeEach(() => {vi.useFakeTimers({toFake: ["performance", "setTimeout", "clearTimeout"]})})
    afterEach(() => {vi.useRealTimers()})
    const setup = (rate = 0.688) => {
        const context = new class extends EventTarget {
            state: AudioContextState = "running"
            sinkId: string | {type: "none"} = ""
            speed = rate
            get currentTime() {return this.speed * performance.now() / 1000}
            readonly setSinkId = vi.fn(async (sink: typeof this.sinkId) => {this.sinkId = sink})
        }
        const idle = vi.fn(() => true)
        const check = () => AudioContexts.recoverSlowClock(context, idle)
        return {context, idle, check}
    }
    it.each([0, 0.99, 1, 1.01])("leaves a clock at %s alone", async rate => {
        const {context, check} = setup(rate)
        const result = check()
        await vi.runAllTimersAsync()
        expect(await result).toBe("skipped")
        expect(context.setSinkId).not.toHaveBeenCalled()
    })
    it("skips unavailable, suspended and intentionally silent outputs", async () => {
        const {context, check} = setup()
        context.state = "suspended"
        expect(await check()).toBe("skipped")
        context.state = "running"
        context.sinkId = {type: "none"}
        expect(await check()).toBe("skipped")
        const native = Object.assign(new EventTarget(), {state: context.state, currentTime: 0})
        expect(await AudioContexts.recoverSlowClock(native, () => true)).toBe("skipped")
        expect(context.setSinkId).not.toHaveBeenCalled()
    })
    it("requires sustained drift and a stopped transport", async () => {
        const {context, idle, check} = setup()
        const transient = check()
        await vi.advanceTimersByTimeAsync(500)
        context.speed = 1
        await vi.runAllTimersAsync()
        expect(await transient).toBe("skipped")
        context.speed = 0.688
        const interrupted = check()
        await vi.advanceTimersByTimeAsync(700)
        idle.mockReturnValue(false)
        await vi.runAllTimersAsync()
        expect(await interrupted).toBe("skipped")
        expect(context.setSinkId).not.toHaveBeenCalled()
    })
    it("ignores a measurement spanning a visibility or context change", async () => {
        const {context, check} = setup()
        for (const type of ["visibilitychange", "statechange", "sinkchange"]) {
            const result = check()
            const target = type === "visibilitychange" ? document : context
            target.dispatchEvent(new Event(type))
            await vi.runAllTimersAsync()
            expect(await result).toBe("skipped")
        }
        expect(context.setSinkId).not.toHaveBeenCalled()
    })
    it("resets once, holds silence for 300 ms and verifies the new rate", async () => {
        const {context, check} = setup()
        const result = check()
        expect(await check()).toBe("skipped")
        await vi.advanceTimersByTimeAsync(1299)
        expect(context.setSinkId.mock.calls).toEqual([[{type: "none"}]])
        await vi.advanceTimersByTimeAsync(1)
        expect(context.setSinkId.mock.calls).toEqual([[{type: "none"}], [""]])
        context.speed = 1
        await vi.runAllTimersAsync()
        expect(await result).toBe("recovered")
    })
    it("reports persistent drift and propagates a failed device switch", async () => {
        const {context, check} = setup()
        const result = check()
        await vi.runAllTimersAsync()
        expect(await result).toBe("unrecovered")
        context.setSinkId.mockRejectedValueOnce(new Error("device unavailable"))
        const rejection = expect(check()).rejects.toThrow("device unavailable")
        await vi.runAllTimersAsync()
        await rejection
    })
    it("restores the default output even if the page hides before verification", async () => {
        const {context, check} = setup()
        const result = check()
        await vi.advanceTimersByTimeAsync(1100)
        const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true)
        await vi.runAllTimersAsync()
        hidden.mockRestore()
        expect(await result).toBe("unverified")
        expect(context.sinkId).toBe("")
    })
    it("preserves an explicit output even if selected during the reset", async () => {
        const {context, check} = setup()
        const result = check()
        await vi.advanceTimersByTimeAsync(1100)
        context.sinkId = "headphones"
        await vi.runAllTimersAsync()
        expect(await result).toBe("unverified")
        expect(await check()).toBe("skipped")
        expect(context.setSinkId.mock.calls).toEqual([[{type: "none"}]])
    })
})
