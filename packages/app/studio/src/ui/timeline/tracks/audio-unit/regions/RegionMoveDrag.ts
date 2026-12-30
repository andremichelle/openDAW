import {Client, Exec, Predicate, Procedure, Provider} from "@opendaw/lib-std"
import {CssUtils, Dragging} from "@opendaw/lib-dom"
import {ClickDistance} from "@/ui/timeline/ClickDistance"

export namespace RegionMoveDrag {
    export type Construct = Readonly<{
        process: Dragging.Process
        origin: Client
        isCopy: Provider<boolean>
        isOutside: Predicate<Client>
        showCursor: Procedure<CssUtils.Cursor>
        begin: Exec
        finish: Exec
    }>

    export const isOutside = ({clientX, clientY}: Client,
                              {left, right, bottom}: Pick<DOMRect, "left" | "right" | "bottom">,
                              lanesLeft: number, belowTracks: boolean): boolean =>
        clientY > bottom || clientX < left || clientX > right || (belowTracks && clientX < lanesLeft)

    export const create = ({
        process, origin, isCopy, isOutside, showCursor, begin, finish
    }: Construct): Dragging.Process => {
        const state: {dragging: boolean, outside: boolean, cursor: CssUtils.Cursor} =
            {dragging: false, outside: false, cursor: "auto"}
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
                    begin()
                }
                state.outside = isOutside(event)
                process.update(state.outside
                    ? {...event, clientX: origin.clientX, clientY: origin.clientY}
                    : event)
                changeCursor(state.outside ? "not-allowed" : isCopy() ? "copy" : "auto")
            },
            approve: () => {
                if (state.dragging && !state.outside) {process.approve?.()} else {cancel()}
            },
            cancel,
            finally: () => {
                finish()
                process.finally?.()
            }
        }
    }
}
