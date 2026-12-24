import {isAbsent, isDefined, Subscription, Terminable, TimeSpan} from "@opendaw/lib-std"
import {Wait} from "@opendaw/lib-runtime"
import {Events} from "@opendaw/lib-dom"
import {AudioContexts} from "@opendaw/studio-core"

// iPadOS and iOS only: every other browser has no navigator.audioSession and never interrupts a context.
export namespace AudioSessions {
    const StuckMillis = 250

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

    /** The browser starts audio on a tap only, and may silence it while the page is hidden or another app plays */
    export const keepRunning = (context: AudioContext): Subscription => {
        let lost = context.state !== "running"
        let busy = false
        // after a return from the background the context may claim to run while its clock stands still
        const isStuck = async (): Promise<boolean> => {
            if (context.state !== "running") {return false}
            const time = context.currentTime
            await Wait.timeSpan(TimeSpan.millis(StuckMillis))
            return context.state === "running" && context.currentTime === time
        }
        const restore = async (): Promise<void> => {
            if (!lost || busy || context.state === "closed") {return}
            if (context.state === "running") {
                busy = true
                const stuck = await isStuck()
                if (stuck) {await context.suspend()}
                busy = false
                if (!stuck) {
                    lost = false
                    return
                }
            }
            // not awaited as busy: outside of a tap the promise stays pending until the next one
            if (await AudioContexts.resume(context)) {lost = false}
        }
        const onVisibility = () => {if (!document.hidden) {lost = true}}
        document.addEventListener("visibilitychange", onVisibility)
        const options: AddEventListenerOptions = {capture: true}
        // on touch screens the end of a touch counts as a tap, its start does not
        return Terminable.many(
            Events.subscribe(window, "touchend", restore, options),
            Events.subscribe(window, "click", restore, options),
            Events.subscribe(context, "statechange", () => {if (context.state === "interrupted") {lost = true}}),
            Terminable.create(() => document.removeEventListener("visibilitychange", onVisibility))
        )
    }
}
