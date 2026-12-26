import {describe, expect, it, vi} from "vitest"
import {TimelineRange} from "@opendaw/studio-core"
import {Snapping} from "./Snapping"

vi.hoisted(() => {
    if (Reflect.get(globalThis, "AudioWorkletNode") === undefined) {Reflect.set(globalThis, "AudioWorkletNode", class {})}
})

describe("Snapping.toggle", () => {
    it("turns snapping off and back to the unit it had", () => {
        const snapping = new Snapping(new TimelineRange())
        snapping.index = 3
        const {name} = snapping.unit
        snapping.toggle()
        expect(snapping.unit.name).toBe("Off")
        snapping.toggle()
        expect(snapping.unit.name).toBe(name)
    })
    it("returns to the unit before Off when Off was chosen in the menu or stepped to", () => {
        const snapping = new Snapping(new TimelineRange())
        snapping.index = 2
        const {name} = snapping.unit
        snapping.toggle()
        const off = snapping.index
        snapping.index = 2
        snapping.index = off
        snapping.toggle()
        expect(snapping.unit.name).toBe(name)
    })
    it("goes to the first unit when nothing was chosen before", () => {
        const snapping = new Snapping(new TimelineRange())
        const {name} = snapping.unit
        snapping.toggle()
        snapping.toggle()
        expect(snapping.unit.name).toBe(name)
    })
})
