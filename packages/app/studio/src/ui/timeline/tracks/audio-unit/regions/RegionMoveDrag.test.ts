import {describe, expect, it, vi} from "vitest"
import {Client} from "@opendaw/lib-std"
import {Dragging} from "@opendaw/lib-dom"
import {RegionMoveDrag} from "./RegionMoveDrag"

const at = (clientX: number, clientY: number): Dragging.Event =>
    ({clientX, clientY, altKey: false, shiftKey: false, ctrlKey: false})

const setup = (copy = false) => {
    const process = {update: vi.fn(), approve: vi.fn(), cancel: vi.fn(), finally: vi.fn()}
    const spies = {showCursor: vi.fn(), rest: vi.fn(), begin: vi.fn(), finish: vi.fn()}
    const drag = RegionMoveDrag.create({
        process, origin: {clientX: 100, clientY: 100}, isCopy: () => copy, ...spies,
        isOutside: ({clientY}: Client) => clientY > 500
    })
    const release = (): void => {
        drag.approve?.()
        drag.finally?.()
    }
    return {drag, process, release, ...spies}
}

describe("RegionMoveDrag", () => {
    it("moves nothing while the pointer stays within the threshold", () => {
        const {drag, process, showCursor, release} = setup()
        drag.update(at(103, 104))
        release()
        expect(process.update).not.toHaveBeenCalled()
        expect(process.approve).not.toHaveBeenCalled()
        expect(showCursor).not.toHaveBeenCalled()
        expect(process.finally).toHaveBeenCalledOnce()
    })
    it("moves once past the threshold, also back near the start", () => {
        const {drag, process, showCursor, release} = setup()
        drag.update(at(106, 100))
        drag.update(at(101, 100))
        release()
        expect(process.update).toHaveBeenCalledTimes(2)
        expect(showCursor).not.toHaveBeenCalled()
        expect(process.approve).toHaveBeenCalledOnce()
    })
    it("shows the copy cursor once for a copy", () => {
        const {drag, showCursor} = setup(true)
        drag.update(at(200, 100))
        drag.update(at(200, 100))
        expect(showCursor).toHaveBeenCalledOnce()
        expect(showCursor).toHaveBeenLastCalledWith("copy")
    })
    it("takes the copy cursor back when cancelled", () => {
        const {drag, process, showCursor} = setup(true)
        drag.update(at(200, 100))
        drag.cancel?.()
        expect(process.cancel).toHaveBeenCalledOnce()
        expect(showCursor).toHaveBeenLastCalledWith("auto")
    })
    it("changes nothing when released outside the timeline", () => {
        const {drag, process, showCursor, rest, begin, finish, release} = setup()
        drag.update(at(80, 600))
        expect(showCursor).toHaveBeenLastCalledWith("not-allowed")
        expect(rest).toHaveBeenCalledOnce()
        expect(process.update).not.toHaveBeenCalled()
        release()
        expect(process.approve).not.toHaveBeenCalled()
        expect(process.cancel).toHaveBeenCalledOnce()
        expect(begin).toHaveBeenCalledOnce()
        expect(finish).toHaveBeenCalledOnce()
    })
    it("moves again after coming back into the timeline", () => {
        const {drag, process, release} = setup()
        drag.update(at(80, 600))
        drag.update(at(200, 300))
        release()
        expect(process.approve).toHaveBeenCalledOnce()
    })
    it("counts other panels and the space beside the lanes as outside", () => {
        const outside = (clientX: number, clientY: number, belowTracks = false) =>
            RegionMoveDrag.isOutside({clientX, clientY}, {left: 200, right: 1000, bottom: 500}, 400, belowTracks)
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
