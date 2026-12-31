import {Promises, Wait} from "@opendaw/lib-runtime"
import {isAbsent, Provider, RuntimeNotifier, TimeSpan} from "@opendaw/lib-std"

type ClockRecovery = "skipped" | "recovered" | "unrecovered" | "unverified"
type Sink = string | {readonly type: "none"}
type OutputContext = Pick<AudioContext, "currentTime" | "state"> & EventTarget & {
    readonly sinkId?: Sink
    setSinkId?(sink: Sink): Promise<void>
}

export class AudioContexts {
    static #failureNotified: boolean = false
    static readonly #checking = new WeakSet<OutputContext>()

    static async recoverSlowClock(context: OutputContext, canReset: Provider<boolean>): Promise<ClockRecovery> {
        if (this.#checking.has(context) || isAbsent(context.setSinkId)) {return "skipped"}
        const ready = () => context.state === "running" && context.sinkId === "" && !document.hidden
        if (!ready() || !canReset()) {return "skipped"}
        this.#checking.add(context)
        try {
            for (let sample = 0; sample < 2; sample++) {
                const rate = await this.#clockRate(context)
                if (!(rate > 0 && rate < 0.85) || !ready() || !canReset()) {return "skipped"}
            }
            await context.setSinkId({type: "none"})
            try {
                // Switching straight back left the clock stalled in Dia 1.62.2.
                await Wait.timeSpan(TimeSpan.millis(300))
            } finally {
                if (typeof context.sinkId === "object" && context.state !== "closed") {
                    await context.setSinkId("")
                }
            }
            await Wait.timeSpan(TimeSpan.millis(500))
            if (!ready()) {return "unverified"}
            const rate = await this.#clockRate(context)
            if (!ready() || !Number.isFinite(rate)) {return "unverified"}
            return Math.abs(rate - 1) < 0.05 ? "recovered" : "unrecovered"
        } finally {
            this.#checking.delete(context)
        }
    }

    static async #clockRate(context: OutputContext): Promise<number> {
        const controller = new AbortController()
        const {signal} = controller
        const invalidate = () => controller.abort()
        document.addEventListener("visibilitychange", invalidate, {signal})
        context.addEventListener("statechange", invalidate, {signal})
        context.addEventListener("sinkchange", invalidate, {signal})
        const start = performance.now()
        const time = context.currentTime
        await Wait.timeSpan(TimeSpan.millis(500))
        const elapsed = performance.now() - start
        const rate = signal.aborted || elapsed > 1000 ? NaN : (context.currentTime - time) * 1000 / elapsed
        controller.abort()
        return rate
    }

    static async resume(context: AudioContext): Promise<boolean> {
        if (context.state !== "suspended") {return context.state === "running"}
        const {status, error} = await Promises.tryCatch(context.resume())
        if (status === "resolved") {return true}
        console.warn("AudioContext.resume rejected", error, {
            state: context.state,
            sampleRate: context.sampleRate,
            hardwareSampleRate: await this.#probeHardwareSampleRate()
        })
        if (!this.#failureNotified) {
            this.#failureNotified = true
            RuntimeNotifier.info({
                headline: "Audio Device Unavailable",
                message: "Your browser could not start the audio device. Check your audio output settings and try again."
            }).then(() => {this.#failureNotified = false})
        }
        return false
    }

    // The rate the browser would pick on its own, to tell a device failure from our 48kHz request being refused.
    static async #probeHardwareSampleRate(): Promise<number> {
        const {status, value: context} = await Promises.tryCatch(Promise.resolve(new AudioContext()))
        if (status === "rejected") {return NaN}
        const {sampleRate} = context
        await Promises.tryCatch(context.close())
        return sampleRate
    }
}
