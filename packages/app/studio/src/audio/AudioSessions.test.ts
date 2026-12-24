import {afterEach, beforeEach, describe, expect, it, vi} from "vitest"
import {AudioSessions} from "@/audio/AudioSessions.ts"

vi.mock("@opendaw/studio-core", () => ({
    AudioContexts: {resume: async (context: AudioContext) => {
        await context.resume()
        return true
    }}
}))

class FakeContext extends EventTarget {
    state: string = "running"
    currentTime = 0
    resumed = 0
    change(state: string): void {
        this.state = state
        this.dispatchEvent(new Event("statechange"))
    }
    async resume(): Promise<void> {
        this.resumed++
        this.change("running")
    }
    async suspend(): Promise<void> {this.change("suspended")}
}

const install = (context: FakeContext) => AudioSessions.keepRunning(context as unknown as AudioContext)
const tap = async () => {
    window.dispatchEvent(new Event("touchend"))
    await vi.advanceTimersByTimeAsync(500)
}

describe("AudioSessions.keepRunning", () => {
    beforeEach(() => {
        vi.useFakeTimers()
        vi.stubGlobal("window", new EventTarget())
        vi.stubGlobal("document", Object.assign(new EventTarget(), {hidden: false}))
    })
    afterEach(() => {
        vi.useRealTimers()
        vi.unstubAllGlobals()
    })
    it("starts a suspended context with the first touch", async () => {
        const context = new FakeContext()
        context.state = "suspended"
        install(context)
        await tap()
        expect(context.state).toBe("running")
    })
    it("starts again when suspended in the background, also a second time", async () => {
        const context = new FakeContext()
        install(context)
        for (const count of [1, 2]) {
            context.change("suspended")
            document.dispatchEvent(new Event("visibilitychange"))
            await tap()
            expect(context.resumed).toBe(count)
        }
    })
    it("resumes an interrupted context", async () => {
        const context = new FakeContext()
        install(context)
        context.change("interrupted")
        await tap()
        expect(context.state).toBe("running")
    })
    it("restarts a context whose clock stands still", async () => {
        const context = new FakeContext()
        install(context)
        document.dispatchEvent(new Event("visibilitychange"))
        await tap()
        expect(context.resumed).toBe(1)
    })
    it("leaves a deliberate suspend alone", async () => {
        const context = new FakeContext()
        install(context)
        await context.suspend()
        await tap()
        expect(context.state).toBe("suspended")
    })
})
