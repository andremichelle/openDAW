import {Client, Exec, Predicate, Procedure, Provider} from "@opendaw/lib-std"
import {CssUtils, Dragging} from "@opendaw/lib-dom"
import {Cursor} from "@/ui/Cursors.ts"

export namespace RegionMoveDrag {
    const Threshold = 4 // pixels

    export type Construct = Readonly<{
        process: Dragging.Process
        origin: Client
        isCopy: Provider<boolean>
        isOutside: Predicate<Client>
        showCursor: Procedure<CssUtils.Cursor | Cursor>
        begin: Exec
        finish: Exec
    }>

    const passed = (from: Client, to: Client): boolean =>
        Math.hypot(to.clientX - from.clientX, to.clientY - from.clientY) >= Threshold

    export const isOutside = ({clientX, clientY}: Client,
                              {left, right, bottom}: Pick<DOMRect, "left" | "right" | "bottom">,
                              lanesLeft: number, belowTracks: boolean): boolean =>
        clientY > bottom || clientX < left || clientX > right || (belowTracks && clientX < lanesLeft)

    export const create = ({
        process, origin, isCopy, isOutside, showCursor, begin, finish
    }: Construct): Dragging.Process => {
        const state = {dragging: false, outside: false}
        return {
            update: (event: Dragging.Event) => {
                if (!state.dragging) {
                    if (!passed(origin, event)) {return}
                    state.dragging = true
                    begin()
                }
                state.outside = isOutside(event)
                process.update(state.outside
                    ? {...event, clientX: origin.clientX, clientY: origin.clientY}
                    : event)
                showCursor(state.outside ? "not-allowed" : isCopy() ? Cursor.CopyRegion : Cursor.MoveRegion)
            },
            approve: () => {
                if (state.dragging && !state.outside) {process.approve?.()} else {process.cancel?.()}
            },
            cancel: () => process.cancel?.(),
            finally: () => {
                finish()
                process.finally?.()
            }
        }
    }
}
