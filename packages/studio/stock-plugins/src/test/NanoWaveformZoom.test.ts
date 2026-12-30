// @vitest-environment jsdom

import {beforeEach, describe, expect, it, vi} from "vitest"
import {Range} from "@opendaw/lib-std"
import {WaveformZoom} from "../../../../../crates/stock-devices/device-nano/editor/WaveformZoom"

const Width = 400

const setup = () => {
    const parent = document.createElement("div")
    const element = document.createElement("canvas")
    parent.appendChild(element)
    element.getBoundingClientRect = () => new DOMRect(0, 0, Width, 50)
    const range = new Range()
    range.minimum = 0.01
    const onPanel = vi.fn()
    parent.addEventListener("wheel", onPanel)
    WaveformZoom.attach(element, range)
    const wheel = (init: WheelEventInit): WheelEvent => {
        const event = new WheelEvent("wheel", {bubbles: true, cancelable: true, ...init})
        element.dispatchEvent(event)
        return event
    }
    return {range, onPanel, wheel}
}

describe("the zoom of Nano's sample display", () => {
    beforeEach(() => {vi.restoreAllMocks()})
    it("maps positions to the display and back", () => {
        const range = new Range()
        range.set(0.25, 0.75)
        expect(WaveformZoom.toUnit(range, 0.25)).toBe(0.0)
        expect(WaveformZoom.toUnit(range, 0.5)).toBe(0.5)
        expect(WaveformZoom.toPosition(range, WaveformZoom.toUnit(range, 0.6))).toBeCloseTo(0.6, 12)
    })
    it("zooms in and keeps the position under the pointer", () => {
        const {range, onPanel, wheel} = setup()
        const clientX = Width * 0.75
        for (let count = 0; count < 10; count++) {
            const event = wheel({deltaY: -100, ctrlKey: true, clientX})
            expect(event.defaultPrevented).toBe(true)
        }
        expect(range.length).toBeLessThan(0.5)
        expect(WaveformZoom.toPosition(range, 0.75)).toBeCloseTo(0.75, 6)
        expect(onPanel).not.toHaveBeenCalled()
    })
    it("stops at the smallest range and returns to the whole sample", () => {
        const {range, wheel} = setup()
        for (let count = 0; count < 200; count++) {wheel({deltaY: -100, shiftKey: true, clientX: 100})}
        expect(range.length).toBeGreaterThanOrEqual(0.01 - 1e-9)
        for (let count = 0; count < 200; count++) {wheel({deltaY: 100, shiftKey: true, clientX: 300})}
        expect([range.min, range.max]).toEqual([0.0, 1.0])
    })
    it("leaves scrolling to the device panel until it is zoomed", () => {
        const {range, onPanel, wheel} = setup()
        expect(wheel({deltaX: 40}).defaultPrevented).toBe(false)
        expect(wheel({deltaY: 40, altKey: true}).defaultPrevented).toBe(false)
        expect(onPanel).toHaveBeenCalledTimes(2)
        range.set(0.2, 0.6)
        expect(wheel({deltaX: 40}).defaultPrevented).toBe(true)
        expect(range.min).toBeCloseTo(0.24, 9)
        expect(range.length).toBeCloseTo(0.4, 9)
        expect(wheel({deltaY: 40}).defaultPrevented).toBe(false)
        expect(onPanel).toHaveBeenCalledTimes(3)
    })
})
