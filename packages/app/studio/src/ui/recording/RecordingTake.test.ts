import {describe, expect, test} from "vitest"
import {AudioData} from "@opendaw/lib-dsp"
import {RecordingTake} from "./RecordingTake"

const create = (channels: ReadonlyArray<ReadonlyArray<number>>): AudioData => {
    const audio = AudioData.create(48000, channels[0].length, channels.length)
    channels.forEach((channel, index) => audio.frames[index].set(channel))
    return audio
}

describe("RecordingTake.moveEdge", () => {
    const range = {from: 100, to: 900}
    test("moves the start", () => expect(RecordingTake.moveEdge(range, "from", 250.4, 1000, 10)).toEqual({from: 250, to: 900}))
    test("moves the end", () => expect(RecordingTake.moveEdge(range, "to", 500.6, 1000, 10)).toEqual({from: 100, to: 501}))
    test("keeps the start inside the take", () => expect(RecordingTake.moveEdge(range, "from", -50, 1000, 10)).toEqual({from: 0, to: 900}))
    test("keeps the end inside the take", () => expect(RecordingTake.moveEdge(range, "to", 5000, 1000, 10)).toEqual({from: 100, to: 1000}))
    test("the start stops before the end", () => expect(RecordingTake.moveEdge(range, "from", 2000, 1000, 10)).toEqual({from: 890, to: 900}))
    test("the end stops after the start", () => expect(RecordingTake.moveEdge(range, "to", 0, 1000, 10)).toEqual({from: 100, to: 110}))
    test("a take shorter than the gap keeps one frame range at most", () =>
        expect(RecordingTake.moveEdge({from: 0, to: 4}, "from", 3, 4, 10)).toEqual({from: 0, to: 4}))
})

const plain = {normalize: false, fade: false}

describe("RecordingTake.render", () => {
    test("cuts the kept part", () => {
        const result = RecordingTake.render(create([[0.1, 0.2, 0.3, 0.4], [0.5, 0.6, 0.7, 0.8]]), {from: 1, to: 3}, plain)
        expect(result.numberOfFrames).toBe(2)
        expect(result.numberOfChannels).toBe(2)
        expect(Array.from(result.frames[0])).toEqual([Float32Array.of(0.2)[0], Float32Array.of(0.3)[0]])
        expect(Array.from(result.frames[1])).toEqual([Float32Array.of(0.6)[0], Float32Array.of(0.7)[0]])
    })
})

describe("RecordingTake.render options", () => {
    test("normalize puts the peak of the kept part at -1 dB and leaves the take untouched", () => {
        const take = create([[0.9, 0.1, -0.25, 0.9]])
        const result = RecordingTake.render(take, {from: 1, to: 3}, {normalize: true, fade: false})
        expect(Math.abs(result.frames[0][1])).toBeCloseTo(Math.pow(10, -1 / 20), 5)
        expect(take.frames[0][2]).toBeCloseTo(-0.25, 6)
    })
    test("fade starts and ends at zero over 1 ms", () => {
        const take = AudioData.create(48000, 480, 1)
        take.frames[0].fill(1)
        const result = RecordingTake.render(take, {from: 0, to: 480}, {normalize: false, fade: true})
        const channel = result.frames[0]
        expect([channel[0], channel[479]]).toEqual([0, 0])
        expect(channel[24]).toBeCloseTo(0.5, 6)
        expect(channel[48]).toBe(1)
        expect(channel[240]).toBe(1)
        expect(take.frames[0][0]).toBe(1)
    })
    test("fade of a take shorter than two fades meets in the middle", () => {
        const take = AudioData.create(48000, 10, 1)
        take.frames[0].fill(1)
        const channel = RecordingTake.render(take, {from: 0, to: 10}, {normalize: false, fade: true}).frames[0]
        expect([channel[0], channel[4], channel[5], channel[9]]).toEqual([0, Float32Array.of(0.8)[0], Float32Array.of(0.8)[0], 0])
    })
})

describe("RecordingTake.normalizeGain", () => {
    test("puts the peak of the kept part at -1 dB", () => {
        const take = create([[0.9, 0.1, -0.25, 0.9]])
        const gain = RecordingTake.normalizeGain(take, {from: 1, to: 3})
        expect(0.25 * gain).toBeCloseTo(Math.pow(10, -1 / 20), 5)
    })
    test("silence keeps unity", () => expect(RecordingTake.normalizeGain(create([[0, 0]]), {from: 0, to: 2})).toBe(1))
    test("scaled multiplies every channel", () => {
        const result = RecordingTake.scaled(create([[0.5], [0.25]]), 2)
        expect([result.frames[0][0], result.frames[1][0]]).toEqual([1, 0.5])
    })
})

describe("RecordingTake.nameOf", () => {
    test("date and time, zero padded", () =>
        expect(RecordingTake.nameOf(new Date(2026, 0, 5, 9, 3, 7))).toBe("Recording 2026-01-05 09.03.07"))
})
