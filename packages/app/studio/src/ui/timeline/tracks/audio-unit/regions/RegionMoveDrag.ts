import {Client, Procedure, Provider} from "@opendaw/lib-std"
import {CssUtils, Dragging} from "@opendaw/lib-dom"
import {Cursor} from "@/ui/Cursors.ts"

export namespace RegionMoveDrag {
    const Threshold = 4 // pixels

    export type Construct = Readonly<{
        process: Dragging.Process
        origin: Client
        isCopy: Provider<boolean>
        showCursor: Procedure<CssUtils.Cursor | Cursor>
    }>

    const passed = (from: Client, to: Client): boolean =>
        Math.hypot(to.clientX - from.clientX, to.clientY - from.clientY) >= Threshold

    export const create = ({process, origin, isCopy, showCursor}: Construct): Dragging.Process => {
        const state = {dragging: false}
        return {
            update: (event: Dragging.Event) => {
                if (!state.dragging) {
                    if (!passed(origin, event)) {return}
                    state.dragging = true
                }
                process.update(event)
                showCursor(isCopy() ? Cursor.CopyRegion : Cursor.MoveRegion)
            },
            approve: () => {
                if (state.dragging) {process.approve?.()} else {process.cancel?.()}
            },
            cancel: () => process.cancel?.(),
            finally: () => process.finally?.()
        }
    }
}
