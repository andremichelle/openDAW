import {clamp, int, Procedure, Subscription, Terminable, unitValue} from "@opendaw/lib-std"
import {Events} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"

/** dragging one finger over a picture, one drag is one undo step */
export namespace PadDrag {
    /** `change` writes the place, both from 0 to 1, up is more */
    export const attach = ({edit, mark}: PluginEditorContext, element: HTMLElement,
                           change: Procedure<{ readonly x: unitValue, readonly y: unitValue }>): Subscription => {
        const fingers = new Set<int>()
        const move = ({clientX, clientY, pointerId}: PointerEvent) => {
            if (!fingers.has(pointerId)) {return}
            const {left, top, width, height} = element.getBoundingClientRect()
            const place = {x: clamp((clientX - left) / width, 0, 1), y: clamp(1 - (clientY - top) / height, 0, 1)}
            edit(() => change(place), false)
        }
        const end = ({pointerId}: PointerEvent) => {if (fingers.delete(pointerId)) {mark()}}
        return Terminable.many(
            Events.subscribe(element, "pointerdown", (event: PointerEvent) => {
                if (event.button !== 0 || fingers.size > 0) {return}
                event.preventDefault()
                element.setPointerCapture(event.pointerId)
                mark()
                fingers.add(event.pointerId)
                move(event)
            }),
            Events.subscribe(element, "pointermove", move),
            Events.subscribe(element, "pointerup", end),
            Events.subscribe(element, "pointercancel", end)
        )
    }
}
