import {describe, expect, it} from "vitest"
import {TwoFingerGesture} from "./TwoFingerGesture"

describe("TwoFingerGesture", () => {
    it("waits until the fingers really moved", () => {
        const gesture = new TwoFingerGesture({x: 100, y: 100}, {x: 200, y: 100})
        expect(gesture.move({x: 103, y: 100}, {x: 203, y: 100})).toBeNull()
    })
    it("pans when both fingers travel together", () => {
        const gesture = new TwoFingerGesture({x: 100, y: 100}, {x: 200, y: 100})
        expect(gesture.move({x: 80, y: 100}, {x: 180, y: 100}))
            .toEqual({type: "pan", x: 130, y: 100, deltaX: 20, deltaY: 0})
        expect(gesture.move({x: 80, y: 90}, {x: 180, y: 90})).toMatchObject({type: "pan", deltaX: 0, deltaY: 10})
    })
    it("pans although the fingers are reported one after the other", () => {
        const gesture = new TwoFingerGesture({x: 100, y: 100}, {x: 200, y: 100})
        expect(gesture.move({x: 80, y: 100}, {x: 200, y: 100})).toBeNull()
        expect(gesture.move({x: 80, y: 100}, {x: 180, y: 100})).toMatchObject({type: "pan", deltaX: 20})
    })
    it("zooms with a thumb at rest", () => {
        const gesture = new TwoFingerGesture({x: 100, y: 100}, {x: 200, y: 100})
        expect(gesture.move({x: 100, y: 100}, {x: 230, y: 100})?.type).toBe("zoom")
    })
    it("shows half the range when the fingers double their distance", () => {
        const gesture = new TwoFingerGesture({x: 100, y: 100}, {x: 200, y: 100})
        expect(gesture.move({x: 50, y: 100}, {x: 250, y: 100})).toEqual({type: "zoom", x: 150, y: 100, scale: -0.5})
    })
    it("keeps its mode until the fingers lift", () => {
        const gesture = new TwoFingerGesture({x: 100, y: 100}, {x: 200, y: 100})
        gesture.move({x: 80, y: 100}, {x: 220, y: 100})
        expect(gesture.move({x: 0, y: 100}, {x: 140, y: 100})?.type).toBe("zoom")
    })
    it("stays finite when the fingers meet", () => {
        const gesture = new TwoFingerGesture({x: 100, y: 100}, {x: 200, y: 100})
        const step = gesture.move({x: 150, y: 100}, {x: 150, y: 100})
        expect(step).toMatchObject({type: "zoom", scale: 100 / TwoFingerGesture.MinDistance - 1})
    })
})
