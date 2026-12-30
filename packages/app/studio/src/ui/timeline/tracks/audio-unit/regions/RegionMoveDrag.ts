import {Client, Procedure, Provider} from "@opendaw/lib-std"
import {CssUtils, Dragging} from "@opendaw/lib-dom"
import {ClickDistance} from "@/ui/timeline/ClickDistance"

export namespace RegionMoveDrag {
    export type Construct = Readonly<{
        process: Dragging.Process
        origin: Client
        isCopy: Provider<boolean>
        showCursor: Procedure<CssUtils.Cursor>
    }>

    export const create = ({process, origin, isCopy, showCursor}: Construct): Dragging.Process => {
        const state: {dragging: boolean, cursor: CssUtils.Cursor} = {dragging: false, cursor: "auto"}
        const changeCursor = (cursor: CssUtils.Cursor): void => {
            if (state.cursor === cursor) {return}
            state.cursor = cursor
            showCursor(cursor)
        }
        return {
            update: (event: Dragging.Event) => {
                if (!state.dragging) {
                    if (!ClickDistance.exceeded(origin, event)) {return}
                    state.dragging = true
                }
                process.update(event)
                changeCursor(isCopy() ? "copy" : "auto")
            },
            approve: () => {
                if (state.dragging) {process.approve?.()} else {process.cancel?.()}
            },
            cancel: () => {
                process.cancel?.()
                changeCursor("auto")
            },
            finally: () => process.finally?.()
        }
    }
}
