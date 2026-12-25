import {beforeEach, describe, expect, it} from "vitest"
import {AudioData} from "@opendaw/lib-dsp"
import {SamplePlayer} from "./SamplePlayer"

type Started = { loop: boolean, args: ReadonlyArray<number> }

const started: Array<Started> = []
const clock = {currentTime: 0.0}
const context = {
    get currentTime() {return clock.currentTime},
    destination: {},
    createBuffer: (_channels: number, length: number) => ({getChannelData: () => new Float32Array(length)}),
    createBufferSource: () => ({
        loop: false, connect: () => {}, disconnect: () => {}, stop: () => {}, onended: null,
        start(...args: ReadonlyArray<number>) {started.push({loop: this.loop, args})}
    })
} as unknown as AudioContext

// issue 669: the loop of the Sample Editor switches while it plays, from where it is
describe("SamplePlayer", () => {
    const audio = AudioData.create(1000, 1000, 1)
    const range = {from: 200, to: 600}
    beforeEach(() => {
        started.length = 0
        clock.currentTime = 0.0
    })
    it("starts at the beginning of the range", () => {
        const player = new SamplePlayer(context)
        player.play(audio, range, false)
        expect(started).toEqual([{loop: false, args: [0.0, 0.2, 0.4]}])
        expect(player.position().unwrap()).toBe(200)
    })
    it("goes on from a position without the loop and ends with the range", () => {
        const player = new SamplePlayer(context)
        clock.currentTime = 1.0
        player.play(audio, range, false, 500)
        expect(started[0].args[1]).toBeCloseTo(0.5, 6)
        expect(started[0].args[2]).toBeCloseTo(0.1, 6)
        clock.currentTime = 1.05
        expect(player.position().unwrap()).toBeCloseTo(550, -1)
    })
    it("goes on from a position with the loop and wraps at the end of the range", () => {
        const player = new SamplePlayer(context)
        player.play(audio, range, true, 500)
        expect(started).toEqual([{loop: true, args: [0.0, 0.5]}])
        clock.currentTime = 0.15
        expect(player.position().unwrap()).toBeCloseTo(250, -1)
    })
})
