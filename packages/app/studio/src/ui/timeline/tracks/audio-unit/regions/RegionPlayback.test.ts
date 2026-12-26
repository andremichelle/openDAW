import {describe, expect, it} from "vitest"
import {RegionPlayback} from "./RegionPlayback"

const createEngine = () => {
    const calls: Array<string> = []
    return {calls, setPosition: (position: number) => {calls.push(`position ${position}`)}, play: () => {calls.push("play")}}
}

describe("RegionPlayback.playFrom", () => {
    it("plays from the earliest region", () => {
        const engine = createEngine()
        expect(RegionPlayback.playFrom(engine, [{position: 3840}, {position: 960}, {position: 7680}])).toBe(true)
        expect(engine.calls).toEqual(["position 960", "play"])
    })
    it("leaves the key to others without a selection", () => {
        const engine = createEngine()
        expect(RegionPlayback.playFrom(engine, [])).toBe(false)
        expect(engine.calls).toEqual([])
    })
})
