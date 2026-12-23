import {isNull, Nullable} from "@opendaw/lib-std"

export namespace AudioNoteDetection {
    export type Note = { position: number, duration: number, detected: number }

    type Frame = { seconds: number, key: number }

    const FRAME = 512
    const HOP = 128
    const MIN_FRAMES = 6
    const MAX_KEY_DRIFT = 0.8 // semitones a frame may leave the running centre before a new note starts

    // shortcut: runs on the calling thread and reads one channel, move to a worker when long files stall the UI
    export const detect = (samples: Float32Array, sampleRate: number): ReadonlyArray<Note> => {
        const factor = Math.max(1, Math.round(sampleRate / 12000))
        const rate = sampleRate / factor
        const low = new Float32Array(Math.floor(samples.length / factor))
        for (let index = 0; index < low.length; index++) {
            let sum = 0.0
            for (let offset = 0; offset < factor; offset++) {sum += samples[index * factor + offset]}
            low[index] = sum / factor
        }
        const minLag = Math.floor(rate / 1000)
        const maxLag = Math.floor(rate / 70)
        const correlation = new Float32Array(maxLag + 2)
        const notes: Array<Note> = []
        const open: Array<Frame> = []
        const close = (): void => {
            if (open.length >= MIN_FRAMES) {
                const keys = open.map(frame => frame.key).sort((left, right) => left - right)
                const position = open[0].seconds
                notes.push({
                    position,
                    duration: open[open.length - 1].seconds + HOP / rate - position,
                    detected: keys[keys.length >> 1]
                })
            }
            open.length = 0
        }
        let centre = 0.0
        for (let position = 0; position + FRAME + maxLag + 1 < low.length; position += HOP) {
            const key = keyAt(low, position, rate, minLag, maxLag, correlation)
            if (isNull(key)) {
                close()
                continue
            }
            if (open.length > 0 && Math.abs(key - centre) > MAX_KEY_DRIFT) {close()}
            if (open.length === 0) {centre = key}
            open.push({seconds: position / rate, key})
            centre += (key - centre) / Math.min(open.length, 8)
        }
        close()
        return notes
    }

    const keyAt = (low: Float32Array, position: number, rate: number, minLag: number, maxLag: number,
                   correlation: Float32Array): Nullable<number> => {
        let energy = 0.0
        for (let index = 0; index < FRAME; index++) {energy += low[position + index] * low[position + index]}
        if (energy / FRAME < 1e-4) {return null}
        let best = 0.0
        for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
            let product = 0.0
            let power = 0.0
            for (let index = 0; index < FRAME; index++) {
                const left = low[position + index]
                const right = low[position + index + lag]
                product += left * right
                power += left * left + right * right
            }
            correlation[lag] = power > 0.0 ? 2.0 * product / power : 0.0
            if (lag >= minLag && lag <= maxLag) {best = Math.max(best, correlation[lag])}
        }
        if (best < 0.6) {return null}
        // the first peak close to the best one, so an octave-down lag does not win
        for (let lag = minLag; lag <= maxLag; lag++) {
            const [before, at, after] = [correlation[lag - 1], correlation[lag], correlation[lag + 1]]
            if (at > 0.9 * best && at >= before && at >= after) {
                const curvature = before - 2.0 * at + after
                const refined = curvature === 0.0 ? lag : lag + (before - after) / (2.0 * curvature)
                return 69.0 + 12.0 * Math.log2(rate / refined / 440.0)
            }
        }
        return null
    }
}
