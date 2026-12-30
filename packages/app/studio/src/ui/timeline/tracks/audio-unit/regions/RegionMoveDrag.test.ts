import {describe, expect, it, vi} from "vitest"
import {Dragging} from "@opendaw/lib-dom"
import {RegionMoveDrag} from "./RegionMoveDrag"

const at = (clientX: number, clientY: number): Dragging.Event =>
    ({clientX, clientY, altKey: false, shiftKey: false, ctrlKey: false})

const setup = (copy = false) => {
    const process = {update: vi.fn(), approve: vi.fn(), cancel: vi.fn(), finally: vi.fn()}
    const showCursor = vi.fn()
    const drag = RegionMoveDrag.create({
        process, origin: {clientX: 100, clientY: 100}, isCopy: () => copy, showCursor
    })
    const release = (): void => {
        drag.approve?.()
        drag.finally?.()
    }
    return {drag, process, showCursor, release}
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
})
