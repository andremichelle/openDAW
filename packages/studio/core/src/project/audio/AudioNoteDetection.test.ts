import {describe, expect, it} from "vitest"
import {AudioNoteDetection} from "./AudioNoteDetection"

const RATE = 48000

// tones as [hertz, seconds], 0 Hz is silence
const phrase = (tones: ReadonlyArray<[number, number]>): Float32Array => {
    const total = tones.reduce((sum, [, seconds]) => sum + seconds, 0.0)
    const samples = new Float32Array(Math.round(total * RATE))
    let offset = 0
    for (const [hertz, seconds] of tones) {
        const length = Math.round(seconds * RATE)
        for (let index = 0; index < length; index++) {
            samples[offset + index] = hertz === 0 ? 0.0 : 0.5 * Math.sin(2.0 * Math.PI * hertz * index / RATE)
        }
        offset += length
    }
    return samples
}

describe("AudioNoteDetection", () => {
    it("finds two notes around a gap", () => {
        const notes = AudioNoteDetection.detect(phrase([[220.0, 0.5], [0, 0.2], [329.63, 0.5]]), RATE)
        expect(notes.length).toBe(2)
        expect(notes[0].detected).toBeCloseTo(57.0, 1)
        expect(notes[1].detected).toBeCloseTo(64.0, 1)
        // a start lands up to one analysis window (about 57 ms) late
        expect(Math.abs(notes[0].position)).toBeLessThan(0.06)
        expect(Math.abs(notes[0].duration - 0.5)).toBeLessThan(0.06)
        expect(Math.abs(notes[1].position - 0.7)).toBeLessThan(0.06)
    })

    it("splits a pitch step without a gap", () => {
        const notes = AudioNoteDetection.detect(phrase([[220.0, 0.5], [246.94, 0.5]]), RATE)
        expect(notes.length).toBe(2)
        expect(notes[1].detected).toBeCloseTo(59.0, 1)
    })

    it("finds nothing in silence", () => {
        expect(AudioNoteDetection.detect(new Float32Array(RATE), RATE).length).toBe(0)
    })
})
