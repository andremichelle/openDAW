import {describe, expect, it, vi} from "vitest"
import {Client, Option} from "@opendaw/lib-std"
import {Dragging} from "@opendaw/lib-dom"
import {RegionMoveDrag} from "./RegionMoveDrag"

const at = (clientX: number, clientY: number): Dragging.Event =>
    ({clientX, clientY, altKey: false, shiftKey: false, ctrlKey: false})

const setup = (copy = false) => {
    const process = {update: vi.fn(), approve: vi.fn(), cancel: vi.fn(), finally: vi.fn()}
    const spies = {showCursor: vi.fn(), rest: vi.fn(), begin: vi.fn(), click: vi.fn(), finish: vi.fn()}
    const carried = {
        over: vi.fn(({clientX}: Client) => clientX < 50), away: vi.fn(), drop: vi.fn(), terminate: vi.fn()
    }
    const drag = RegionMoveDrag.create({
        process, origin: {clientX: 100, clientY: 100}, isCopy: () => copy, ...spies,
        isOutside: ({clientY}: Client) => clientY > 500, carry: () => Option.wrap(carried)
    })
    const release = (): void => {
        drag.approve?.()
        drag.finally?.()
    }
    return {drag, process, release, carried, ...spies}
}

describe("RegionMoveDrag", () => {
    it("moves nothing while the pointer stays within the threshold", () => {
        const {drag, process, showCursor, click, release} = setup()
        drag.update(at(103, 104))
        release()
        expect(click).toHaveBeenCalledOnce()
        expect(process.update).not.toHaveBeenCalled()
        expect(process.approve).not.toHaveBeenCalled()
        expect(showCursor).not.toHaveBeenCalled()
        expect(process.finally).toHaveBeenCalledOnce()
    })
    it("moves once past the threshold, also back near the start", () => {
        const {drag, process, showCursor, click, release} = setup()
        drag.update(at(106, 100))
        drag.update(at(101, 100))
        release()
        expect(click).not.toHaveBeenCalled()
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
    it("is no click when cancelled", () => {
        const {drag, process, click} = setup()
        drag.update(at(200, 100))
        drag.cancel?.()
        drag.finally?.()
        expect(process.cancel).toHaveBeenCalledOnce()
        expect(click).not.toHaveBeenCalled()
    })
    it("drops onto an accepting target and leaves the region where it was", () => {
        const {drag, process, showCursor, carried, release} = setup()
        drag.update(at(20, 600))
        expect(showCursor).toHaveBeenLastCalledWith("copy")
        release()
        expect(process.approve).not.toHaveBeenCalled()
        expect(process.cancel).toHaveBeenCalledOnce()
        expect(carried.drop).toHaveBeenCalledOnce()
        expect(carried.terminate).toHaveBeenCalledOnce()
    })
    it("drops nothing beside a target, back in the timeline or when cancelled", () => {
        const beside = setup()
        beside.drag.update(at(20, 600))
        beside.drag.update(at(80, 600))
        beside.release()
        expect(beside.carried.drop).not.toHaveBeenCalled()
        const back = setup()
        back.drag.update(at(20, 600))
        back.drag.update(at(20, 300))
        expect(back.carried.away).toHaveBeenCalledOnce()
        back.release()
        expect(back.carried.drop).not.toHaveBeenCalled()
        expect(back.process.approve).toHaveBeenCalledOnce()
        const cancelled = setup()
        cancelled.drag.update(at(20, 600))
        cancelled.drag.cancel?.()
        cancelled.drag.finally?.()
        expect(cancelled.carried.drop).not.toHaveBeenCalled()
        expect(cancelled.carried.terminate).toHaveBeenCalledOnce()
    })
})
