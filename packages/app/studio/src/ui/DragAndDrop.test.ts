// @vitest-environment jsdom

import {describe, expect, it} from "vitest"
import {DragAndDrop} from "@/ui/DragAndDrop"

// Live errors 1375 to 1377: a device editor loaded on demand sits in a wrapper (display: contents) inside the chain,
// the insert marker went before the editor in the wrapper, which is no child of the chain, and the drag threw.
describe("DragAndDrop.findInsertLocation", () => {
    const editor = (index: number): HTMLElement => {
        const element = document.createElement("div")
        element.setAttribute("data-drag", "")
        element.getBoundingClientRect = () => new DOMRect(index * 100, 0, 100, 100)
        return element
    }
    const lazy = (index: number): HTMLElement => {
        const wrapper = document.createElement("div")
        wrapper.setAttribute("data-drag", "")
        wrapper.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0)
        wrapper.appendChild(editor(index))
        return wrapper
    }
    const button = (): HTMLElement => document.createElement("div")
    const chain = (): HTMLElement => {
        const element = document.createElement("div")
        element.append(button(), editor(0), button(), lazy(1), button(), editor(2), button())
        return element
    }
    const at = (clientX: number) => ({clientX, clientY: 0})

    it("returns the wrapper of an editor loaded on demand, a child of the chain", () => {
        const element = chain()
        const [index, successor] = DragAndDrop.findInsertLocation(at(120), element)
        expect(index).toBe(1)
        expect(successor?.parentElement).toBe(element)
        const marker = document.createElement("div")
        element.insertBefore(marker, successor)
        expect(marker.nextElementSibling).toBe(successor)
    })

    it("places by the middle of the editor inside a wrapper", () => {
        const element = chain()
        expect(DragAndDrop.findInsertLocation(at(10), element)[0]).toBe(0)
        expect(DragAndDrop.findInsertLocation(at(60), element)[0]).toBe(1)
        expect(DragAndDrop.findInsertLocation(at(140), element)[0]).toBe(1)
        expect(DragAndDrop.findInsertLocation(at(160), element)[0]).toBe(2)
        expect(DragAndDrop.findInsertLocation(at(260), element)).toEqual([3, null])
    })
})
