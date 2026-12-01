import {afterEach, beforeEach, describe, expect, it, vi} from "vitest"
import {Option, Procedure, Terminable} from "@opendaw/lib-std"
import {EngineFacade} from "@opendaw/studio-core"

// Issue #587: a start cancelled while it waits for the codec probe must not stop a newer start when it resumes.

const pendingCodecs: Array<Procedure<Option<unknown>>> = []

vi.mock("@/service/ScreenRecording", () => ({
    ScreenRecording: {selectCodecs: () => new Promise(resolve => pendingCodecs.push(resolve))}
}))

class Track extends EventTarget {
    readyState: MediaStreamTrackState = "live"
    contentHint = ""
    stop(): void {this.readyState = "ended"}
    getSettings() {return {width: 1920, height: 1080}}
}

const tick = () => new Promise(resolve => setTimeout(resolve, 0))

describe("ScreenRecorder (#587)", () => {
    const tracks: Array<Track> = []
    beforeEach(() => {
        pendingCodecs.length = 0
        tracks.length = 0
        vi.stubGlobal("navigator", {
            userAgent: "node", mediaDevices: {
                getDisplayMedia: async () => {
                    const track = new Track()
                    tracks.push(track)
                    return {getTracks: () => [track], getVideoTracks: () => [track]}
                }
            }
        })
    })
    afterEach(() => {vi.unstubAllGlobals()})

    const createRecorder = async () => {
        const {ScreenRecorder} = await import("./ScreenRecorder")
        const audioContext = {
            sampleRate: 48000,
            createMediaStreamDestination: () => ({stream: {getAudioTracks: () => [new Track()]}})
        } as unknown as AudioContext
        const engine = {worklet: Option.None, subscribeWorkletChanged: () => Terminable.Empty} as unknown as EngineFacade
        return new ScreenRecorder(audioContext, engine)
    }

    it("a cancelled start that resumes after a newer start leaves the newer one running", async () => {
        const recorder = await createRecorder()
        const older = recorder.start()
        await tick()
        expect(pendingCodecs.length).toBe(1)
        recorder.stop()
        expect(tracks[0].readyState).toBe("ended")
        const newer = recorder.start()
        await tick()
        expect(pendingCodecs.length).toBe(2)
        expect(recorder.recording.getValue()).true
        pendingCodecs[0](Option.wrap({}))
        await older
        expect(recorder.recording.getValue()).true
        expect(tracks[1].readyState).toBe("live")
        recorder.stop()
        expect(tracks[1].readyState).toBe("ended")
        pendingCodecs[1](Option.wrap({}))
        await newer
        expect(recorder.recording.getValue()).false
    })

    it("a cancelled start whose codec probe finds nothing leaves the newer one running", async () => {
        const recorder = await createRecorder()
        const older = recorder.start()
        await tick()
        recorder.stop()
        const newer = recorder.start()
        await tick()
        pendingCodecs[0](Option.None)
        await older
        expect(recorder.recording.getValue()).true
        expect(tracks[1].readyState).toBe("live")
        recorder.stop()
        pendingCodecs[1](Option.wrap({}))
        await newer
    })
})
