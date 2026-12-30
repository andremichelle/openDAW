import {Client, Exec, MutableObservableOption, Option, Predicate, Procedure, Provider} from "@opendaw/lib-std"
import {CssUtils, Dragging} from "@opendaw/lib-dom"
import {ClickDistance} from "@/ui/timeline/ClickDistance"
import {DragAndDrop} from "@/ui/DragAndDrop"

export namespace RegionMoveDrag {
    export type Construct = Readonly<{
        process: Dragging.Process
        origin: Client
        isCopy: Provider<boolean>
        isOutside: Predicate<Client>
        showCursor: Procedure<CssUtils.Cursor>
        carry: Provider<Option<DragAndDrop.PointerDrag>>
        begin: Exec
        click: Exec
        finish: Exec
    }>

    export const isOutside = ({clientX, clientY}: Client,
                              {left, right, bottom}: Pick<DOMRect, "left" | "right" | "bottom">,
                              lanesLeft: number, belowTracks: boolean): boolean =>
        clientY > bottom || clientX < left || clientX > right || (belowTracks && clientX < lanesLeft)

    export const create = ({
        process, origin, isCopy, isOutside, showCursor, carry, begin, click, finish
    }: Construct): Dragging.Process => {
        const state: {dragging: boolean, outside: boolean, accepted: boolean, cursor: CssUtils.Cursor} =
            {dragging: false, outside: false, accepted: false, cursor: "auto"}
        const carried = new MutableObservableOption<DragAndDrop.PointerDrag>()
        const changeCursor = (cursor: CssUtils.Cursor): void => {
            if (state.cursor === cursor) {return}
            state.cursor = cursor
            showCursor(cursor)
        }
        const cancel = (): void => {
            process.cancel?.()
            changeCursor("auto")
        }
        return {
            update: (event: Dragging.Event) => {
                if (!state.dragging) {
                    if (!ClickDistance.exceeded(origin, event)) {return}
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
                changeCursor(state.outside && !state.accepted ? "not-allowed"
                    : state.accepted || isCopy() ? "copy" : "auto")
            },
            approve: () => {
                if (state.dragging && !state.outside) {
                    process.approve?.()
                    return
                }
                cancel()
                if (!state.dragging) {
                    click()
                } else if (state.accepted) {
                    carried.ifSome(drag => drag.drop())
                }
            },
            cancel,
            finally: () => {
                carried.ifSome(drag => drag.terminate())
                finish()
                process.finally?.()
            }
        }
    }
}
