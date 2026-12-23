import {isAbsent, isNull, Terminable} from "@opendaw/lib-std"
import {Events} from "@opendaw/lib-dom"

// Safari zooms and shifts the page itself, which leaves the studio stuck behind an enlarged view.
export namespace PageZoom {
    export const prevent = (owner: WindowProxy): Terminable => {
        const document = owner.document
        const viewport = owner.visualViewport
        const settle = () => {
            if (isNull(viewport) || Events.isTextInput(document.activeElement)) {return}
            if (viewport.scale > 1.01) {resetScale(document)}
            if (viewport.offsetTop !== 0 || owner.scrollY !== 0) {owner.scrollTo(0, 0)}
        }
        return Terminable.many(
            Events.subscribeAny(document, "gesturestart", Events.PreventDefault, {passive: false}),
            Events.subscribeAny(document, "gesturechange", Events.PreventDefault, {passive: false}),
            Events.subscribe(document, "touchmove", (event: TouchEvent) => {
                if (event.touches.length > 1 && event.cancelable) {event.preventDefault()}
            }, {passive: false, capture: true}),
            Events.subscribe(document, "focusout", () => {setTimeout(settle, 300)}),
            isNull(viewport) ? Terminable.Empty : Events.subscribe(viewport, "resize", settle)
        )
    }

    // A changed viewport rule makes Safari apply the scale limit again
    const resetScale = (document: Document): void => {
        const meta = document.querySelector("meta[name=viewport]")
        if (isAbsent(meta)) {return}
        const content = meta.getAttribute("content") ?? ""
        const limit = ", minimum-scale=1.0"
        meta.setAttribute("content", content.endsWith(limit) ? content.slice(0, -limit.length) : content + limit)
    }
}
