import {Client, Exec, MutableObservableOption, Option, Predicate, Procedure, Provider} from "@opendaw/lib-std"
import {CssUtils, Dragging} from "@opendaw/lib-dom"
import {Cursor} from "@/ui/Cursors.ts"
import {DragAndDrop} from "@/ui/DragAndDrop"

export namespace RegionMoveDrag {
    const Threshold = 4 // pixels

    export type Construct = Readonly<{
        process: Dragging.Process
        origin: Client
        isCopy: Provider<boolean>
        isOutside: Predicate<Client>
        showCursor: Procedure<CssUtils.Cursor | Cursor>
        carry: Provider<Option<DragAndDrop.PointerDrag>>
        begin: Exec
        click: Exec
        finish: Exec
    }>

    const passed = (from: Client, to: Client): boolean =>
        Math.hypot(to.clientX - from.clientX, to.clientY - from.clientY) >= Threshold

    export const isOutside = ({clientX, clientY}: Client,
                              {left, right, bottom}: Pick<DOMRect, "left" | "right" | "bottom">,
                              lanesLeft: number, belowTracks: boolean): boolean =>
        clientY > bottom || clientX < left || clientX > right || (belowTracks && clientX < lanesLeft)

    export const create = ({
        process, origin, isCopy, isOutside, showCursor, carry, begin, click, finish
    }: Construct): Dragging.Process => {
        const state = {dragging: false, outside: false, accepted: false}
        const carried = new MutableObservableOption<DragAndDrop.PointerDrag>()
        return {
            update: (event: Dragging.Event) => {
                if (!state.dragging) {
                    if (!passed(origin, event)) {return}
                    state.dragging = true
                    carried.wrapOption(carry())
                    begin()
                }
                state.outside = isOutside(event)
                if (!state.outside) {carried.ifSome(drag => drag.away())}
                state.accepted = state.outside && carried.mapOr(drag => drag.over(event), false)
                process.update(state.outside
                    ? {...event, clientX: origin.clientX, clientY: origin.clientY}
                    : event)
                showCursor(state.outside && !state.accepted ? "not-allowed"
                    : state.accepted || isCopy() ? Cursor.CopyRegion : Cursor.MoveRegion)
            },
            approve: () => {
                if (state.dragging && !state.outside) {
                    process.approve?.()
                    return
                }
                process.cancel?.()
                if (!state.dragging) {
                    click()
                } else if (state.accepted) {
                    carried.ifSome(drag => drag.drop())
                }
            },
            cancel: () => process.cancel?.(),
            finally: () => {
                carried.ifSome(drag => drag.terminate())
                finish()
                process.finally?.()
            }
        }
    }
}
