import {Client, Exec, Func, Option, Predicate, Procedure, Provider} from "@opendaw/lib-std"
import {CssUtils, Dragging} from "@opendaw/lib-dom"
import {Cursor} from "@/ui/Cursors.ts"
import {AudioRegionDrop} from "@/ui/AudioRegionDrop"

export namespace RegionMoveDrag {
    export const Threshold = 4 // pixels

    export type Construct = Readonly<{
        process: Dragging.Process
        origin: Client
        isCopy: Provider<boolean>
        isOutside: Predicate<Client>
        findDrop: Func<Client, Option<AudioRegionDrop.Hover>>
        dropOnto: (hover: AudioRegionDrop.Hover, at: Client) => void
        showCursor: Procedure<CssUtils.Cursor | Cursor>
        begin: Exec
        click: Exec
        finish: Exec
    }>

    export const passed = (from: Client, to: Client): boolean =>
        Math.hypot(to.clientX - from.clientX, to.clientY - from.clientY) >= Threshold

    // another panel, or the empty space beside the lanes. Above the tracks a drag stays on the first one
    export const isOutside = ({clientX, clientY}: Client, {left, right, bottom}: Pick<DOMRect, "left" | "right" | "bottom">,
                              lanesLeft: number, belowTracks: boolean): boolean =>
        clientY > bottom || clientX < left || clientX > right || (belowTracks && clientX < lanesLeft)

    export const create = ({
        process, origin, isCopy, isOutside, findDrop, dropOnto, showCursor, begin, click, finish
    }: Construct): Dragging.Process => {
        const state: { dragging: boolean, outside: boolean, at: Client, hover: Option<AudioRegionDrop.Hover> } =
            {dragging: false, outside: false, at: origin, hover: Option.None}
        const hover = (next: Option<AudioRegionDrop.Hover>): void => {
            if (state.hover.unwrapOrNull() === next.unwrapOrNull()) {return}
            state.hover.ifSome(({highlight}) => highlight.classList.remove("accept"))
            next.ifSome(({highlight}) => highlight.classList.add("accept"))
            state.hover = next
        }
        return {
            update: (event: Dragging.Event) => {
                if (!state.dragging) {
                    if (!passed(origin, event)) {return}
                    state.dragging = true
                    begin()
                }
                state.at = {clientX: event.clientX, clientY: event.clientY}
                hover(findDrop(event))
                state.outside = state.hover.isEmpty() && isOutside(event)
                const away = state.hover.nonEmpty() || state.outside
                process.update(away ? {...event, clientX: origin.clientX, clientY: origin.clientY} : event)
                showCursor(state.outside ? "not-allowed"
                    : isCopy() || state.hover.nonEmpty() ? Cursor.CopyRegion : Cursor.MoveRegion)
            },
            approve: () => {
                if (state.hover.nonEmpty()) {
                    process.cancel?.()
                    dropOnto(state.hover.unwrap(), state.at)
                } else if (state.dragging && !state.outside) {
                    process.approve?.()
                } else {
                    process.cancel?.()
                    if (!state.dragging) {click()}
                }
            },
            cancel: () => process.cancel?.(),
            finally: () => {
                hover(Option.None)
                finish()
                process.finally?.()
            }
        }
    }
}
