import {describe, expect, it, vi} from "vitest"
import {Client, Option} from "@opendaw/lib-std"
import {Dragging} from "@opendaw/lib-dom"
import {Cursor} from "@/ui/Cursors.ts"
import {AudioRegionDrop} from "@/ui/AudioRegionDrop"
import {RegionMoveDrag} from "./RegionMoveDrag"

const TimelineBottom = 500

const at = (clientX: number, clientY: number, altKey = false): Dragging.Event =>
    ({clientX, clientY, altKey, shiftKey: false, ctrlKey: false})

const setup = (copy = false) => {
    const classes = new Set<string>()
    const pad = {
        highlight: {classList: {add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name)}},
        drop: vi.fn()
    } as unknown as AudioRegionDrop.Hover
    const process = {update: vi.fn(), approve: vi.fn(), cancel: vi.fn(), finally: vi.fn()}
    const spies = {begin: vi.fn(), click: vi.fn(), finish: vi.fn(), showCursor: vi.fn(), dropOnto: vi.fn()}
    const drag = RegionMoveDrag.create({
        process, origin: {clientX: 100, clientY: 100}, isCopy: () => copy, ...spies,
        isOutside: ({clientY}: Client) => clientY > TimelineBottom,
        findDrop: ({clientX, clientY}: Client) => clientY > TimelineBottom && clientX < 50 ? Option.wrap(pad) : Option.None
    })
    const release = (): void => {
        drag.approve?.()
        drag.finally?.()
    }
    return {drag, process, pad, classes, release, ...spies}
}

describe("RegionMoveDrag", () => {
    it("is a click while the pointer stays within the threshold", () => {
        const {drag, process, release, begin, click, finish} = setup()
        drag.update(at(102, 102))
        release()
        expect(begin).not.toHaveBeenCalled()
        expect(process.update).not.toHaveBeenCalled()
        expect(process.approve).not.toHaveBeenCalled()
        expect(click).toHaveBeenCalledOnce()
        expect(finish).toHaveBeenCalledOnce()
    })
    it("moves once past the threshold", () => {
        const {drag, process, release, begin, click, showCursor} = setup()
        drag.update(at(104, 100))
        drag.update(at(200, 100))
        release()
        expect(begin).toHaveBeenCalledOnce()
        expect(showCursor).toHaveBeenLastCalledWith(Cursor.MoveRegion)
        expect(process.approve).toHaveBeenCalledOnce()
        expect(process.cancel).not.toHaveBeenCalled()
        expect(click).not.toHaveBeenCalled()
    })
    it("shows the copy cursor for a copy", () => {
        const {drag, showCursor} = setup(true)
        drag.update(at(200, 100, true))
        expect(showCursor).toHaveBeenLastCalledWith(Cursor.CopyRegion)
    })
    it("drops onto a target and leaves the region where it was", () => {
        const {drag, process, pad, classes, release, dropOnto} = setup()
        drag.update(at(20, 600))
        expect(classes.has("accept")).toBe(true)
        expect(process.update).toHaveBeenLastCalledWith(expect.objectContaining({clientX: 100, clientY: 100}))
        release()
        expect(process.cancel).toHaveBeenCalledOnce()
        expect(process.approve).not.toHaveBeenCalled()
        expect(dropOnto).toHaveBeenCalledWith(pad, {clientX: 20, clientY: 600})
        expect(classes.has("accept")).toBe(false)
    })
    it("changes nothing when released beside a target in another panel", () => {
        const {drag, process, release, click, showCursor, dropOnto} = setup()
        drag.update(at(20, 600))
        drag.update(at(80, 600))
        expect(showCursor).toHaveBeenLastCalledWith("not-allowed")
        expect(process.update).toHaveBeenLastCalledWith(expect.objectContaining({clientX: 100, clientY: 100}))
        release()
        expect(process.approve).not.toHaveBeenCalled()
        expect(process.cancel).toHaveBeenCalledOnce()
        expect(dropOnto).not.toHaveBeenCalled()
        expect(click).not.toHaveBeenCalled()
    })
    it("moves again after coming back from another panel", () => {
        const {drag, process, release} = setup()
        drag.update(at(80, 600))
        drag.update(at(200, 300))
        release()
        expect(process.approve).toHaveBeenCalledOnce()
    })
    it("clears the highlight when cancelled over a target", () => {
        const {drag, process, classes, dropOnto} = setup()
        drag.update(at(20, 600))
        drag.cancel?.()
        drag.finally?.()
        expect(process.cancel).toHaveBeenCalledOnce()
        expect(dropOnto).not.toHaveBeenCalled()
        expect(classes.size).toBe(0)
    })
    it("counts other panels and the space beside the lanes as outside", () => {
        const timeline = {left: 200, right: 1000, bottom: TimelineBottom}
        const outside = (clientX: number, clientY: number, belowTracks = false) =>
            RegionMoveDrag.isOutside({clientX, clientY}, timeline, 400, belowTracks)
        expect(outside(500, 300)).toBe(false)
        expect(outside(500, 480, true)).toBe(false)
        expect(outside(300, 300)).toBe(false)
        expect(outside(300, 480, true)).toBe(true)
        expect(outside(500, 501, true)).toBe(true)
        expect(outside(199, 300)).toBe(true)
        expect(outside(1001, 480, true)).toBe(true)
        expect(outside(500, -20)).toBe(false)
    })
})
