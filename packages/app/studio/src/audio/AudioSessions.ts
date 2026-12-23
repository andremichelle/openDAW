import {isAbsent, isDefined} from "@opendaw/lib-std"
import {Events} from "@opendaw/lib-dom"
import {AudioContexts} from "@opendaw/studio-core"

// iPadOS and iOS only: every other browser has no navigator.audioSession and never interrupts a context.
export namespace AudioSessions {
    // "playback" keeps the sound on while the device is muted, a microphone needs "play-and-record"
    export const install = (): void => {
        const session = navigator.audioSession
        if (isAbsent(session)) {return}
        session.type = "playback"
        const devices = navigator.mediaDevices
        if (isAbsent(devices)) {return}
        const getUserMedia = devices.getUserMedia.bind(devices)
        devices.getUserMedia = constraints => {
            if (isDefined(constraints?.audio) && constraints.audio !== false) {session.type = "play-and-record"}
            return getUserMedia(constraints)
        }
    }

    // Another app or a call interrupts the context for good, the next tap brings it back
    export const resumeInterrupted = (context: AudioContext): void => {
        Events.subscribe(window, "click", () => {
            if (context.state === "interrupted") {AudioContexts.resume(context).then()}
        }, {capture: true})
    }
}
