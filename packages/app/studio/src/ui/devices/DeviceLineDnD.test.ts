// @vitest-environment jsdom

import {describe, expect, it} from "vitest"
import {isDefined} from "@opendaw/lib-std"

if (!isDefined(Reflect.get(globalThis, "AudioWorkletNode"))) {Reflect.set(globalThis, "AudioWorkletNode", class {})}
const {DeviceLineDnD} = await import("@/ui/devices/DeviceLineDnD")

// A device line of 16 px icons side by side: an instrument layer holds MIDI effects, its instrument and audio
// effects. A drop lands in the chain of its own kind, at the icon whose middle the pointer is left of.
describe("DeviceLineDnD", () => {
    const line = (...kinds: ReadonlyArray<"midi" | "instrument" | "audio">): HTMLElement => {
        const element = document.createElement("div")
        kinds.forEach((kind, index) => {
            const icon = document.createElement("div")
            icon.setAttribute("data-line-icon", "")
            if (kind !== "instrument") {icon.setAttribute("data-chain", kind)}
            icon.getBoundingClientRect = () => new DOMRect(index * 16, 0, 16, 16)
            element.appendChild(icon)
        })
        return element
    }
    const at = (clientX: number) => ({clientX})
    const marked = (element: HTMLElement): ReadonlyArray<string> => Array.from(element.children)
        .map((icon, index) => icon.classList.contains("insert-before") ? `before ${index}`
            : icon.classList.contains("insert-after") ? `after ${index}` : "")
        .filter(text => text.length > 0)
        .concat(element.classList.contains("insert-into") ? ["into"] : [])

    it("finds the position by the middle of each icon of the dragged kind", () => {
        const element = line("audio", "audio", "audio")
        expect(DeviceLineDnD.indexAt(at(2), element, "audio")).toBe(0)
        expect(DeviceLineDnD.indexAt(at(10), element, "audio")).toBe(1)
        expect(DeviceLineDnD.indexAt(at(30), element, "audio")).toBe(2)
        expect(DeviceLineDnD.indexAt(at(47), element, "audio")).toBe(3)
    })

    it("keeps an audio effect after the instrument and a MIDI effect before it", () => {
        const element = line("midi", "instrument", "audio")
        expect(DeviceLineDnD.indexAt(at(2), element, "audio")).toBe(0)
        expect(DeviceLineDnD.indexAt(at(47), element, "audio")).toBe(1)
        expect(DeviceLineDnD.indexAt(at(2), element, "midi")).toBe(0)
        expect(DeviceLineDnD.indexAt(at(47), element, "midi")).toBe(1)
    })

    it("marks before the icon at the index, after the last one at the end", () => {
        const element = line("audio", "audio")
        DeviceLineDnD.mark(element, "audio", 1)
        expect(marked(element)).toEqual(["before 1"])
        DeviceLineDnD.mark(element, "audio", 2)
        expect(marked(element)).toEqual(["after 1"])
        DeviceLineDnD.clear(element)
        expect(marked(element)).toEqual([])
    })

    it("marks an empty chain next to the other icons: MIDI before them, audio after them", () => {
        const element = line("instrument")
        DeviceLineDnD.mark(element, "midi", 0)
        expect(marked(element)).toEqual(["before 0"])
        DeviceLineDnD.mark(element, "audio", 0)
        expect(marked(element)).toEqual(["after 0"])
    })

    it("marks the whole line when it holds no icon at all", () => {
        const element = line()
        DeviceLineDnD.mark(element, "audio", 0)
        expect(marked(element)).toEqual(["into"])
    })
})
