import {int, isAbsent, isNotNull, isNull, Nullable, Terminable} from "@opendaw/lib-std"
import {Events} from "@opendaw/lib-dom"
import {TwoFingerGesture} from "@/ui/TwoFingerGesture"
import {TouchWheel} from "@/ui/TouchWheel"

// Two fingers scroll and zoom the views that opted in. A pen on the glass turns resting fingers (the palm) off.
export namespace TouchGestures {
    type Touch = { readonly id: int, readonly target: Element, readonly originX: number, readonly originY: number, x: number, y: number }
    type Active = { readonly first: Touch, readonly second: Touch, readonly surface: Element, readonly gesture: TwoFingerGesture }

    // a first finger that travelled further is busy dragging something
    const DragSlop = 24.0
    // a pen on the glass reports all the time, a silent one has left without telling
    const PenSilenceMs = 1000.0
    const Selector = "[data-touch-gestures]"
    // played with several fingers at once
    const Played = "[data-multi-touch]"

    export const enable = (element: Element): void => element.setAttribute("data-touch-gestures", "")

    export const install = (owner: WindowProxy): Terminable => {
        const touches = new Map<int, Touch>()
        const swallowed = new Set<int>()
        let active: Nullable<Active> = null
        let penId: Nullable<int> = null
        let penTime = Number.NEGATIVE_INFINITY
        let releasing = false
        const isPenDown = () => isNotNull(penId) && performance.now() - penTime < PenSilenceMs
        const swallow = (event: Event) => {
            if (event.cancelable) {event.preventDefault()}
            event.stopImmediatePropagation()
        }
        // Ends whatever the finger has begun, its remaining events are kept from the views
        const release = ({id, target, x, y}: Touch) => {
            if (swallowed.has(id)) {return}
            swallowed.add(id)
            releasing = true
            target.dispatchEvent(new PointerEvent("pointercancel", {
                pointerId: id, pointerType: "touch", bubbles: true, composed: true, clientX: x, clientY: y
            }))
            releasing = false
        }
        const begin = (first: Touch, second: Touch): boolean => {
            if (isNotNull(first.target.closest(Played)) || isNotNull(second.target.closest(Played))) {return false}
            const surface = first.target.closest(Selector) ?? second.target.closest(Selector)
            if (isNull(surface)) {return false}
            if (Math.hypot(first.x - first.originX, first.y - first.originY) > DragSlop) {return false}
            release(first)
            swallowed.add(second.id)
            active = {first, second, surface, gesture: new TwoFingerGesture(first, second)}
            return true
        }
        const onDown = (event: PointerEvent) => {
            if (event.pointerType === "pen") {
                penId = event.pointerId
                penTime = performance.now()
                active = null
                touches.forEach(release)
                return
            }
            if (event.pointerType !== "touch" || !(event.target instanceof Element)) {return}
            // the first finger on the glass: whatever is still listed has left without telling
            if (event.isPrimary) {
                touches.clear()
                swallowed.clear()
                active = null
            }
            const {pointerId: id, target, clientX: x, clientY: y} = event
            const touch: Touch = {id, target, originX: x, originY: y, x, y}
            const others = Array.from(touches.values())
            touches.set(id, touch)
            if (isPenDown() || isNotNull(active)) {
                swallowed.add(id)
                swallow(event)
            } else if (others.length === 1 && !swallowed.has(others[0].id) && begin(others[0], touch)) {
                swallow(event)
            }
        }
        const onMove = (event: PointerEvent) => {
            if (event.pointerId === penId) {
                penTime = performance.now()
                if (event.buttons === 0) {penId = null}
            }
            const touch = touches.get(event.pointerId)
            if (isAbsent(touch)) {return}
            touch.x = event.clientX
            touch.y = event.clientY
            if (!swallowed.has(touch.id)) {return}
            swallow(event)
            if (isNull(active) || (touch !== active.first && touch !== active.second)) {return}
            const {first, second, surface, gesture} = active
            const step = gesture.move(first, second)
            if (isNull(step)) {return}
            surface.dispatchEvent(step.type === "zoom"
                ? TouchWheel.zoom(step.x, step.y, step.scale)
                : TouchWheel.pan(step.x, step.y, step.deltaX, step.deltaY))
        }
        const onEnd = (event: PointerEvent) => {
            if (releasing) {return}
            if (event.pointerId === penId) {penId = null}
            const touch = touches.get(event.pointerId)
            if (isAbsent(touch)) {return}
            touches.delete(touch.id)
            if (touch === active?.first || touch === active?.second) {active = null}
            if (swallowed.delete(touch.id)) {swallow(event)}
        }
        return Terminable.many(
            Events.subscribe(owner, "pointerdown", onDown, {capture: true}),
            Events.subscribe(owner, "pointermove", onMove, {capture: true}),
            Events.subscribe(owner, "pointerup", onEnd, {capture: true}),
            Events.subscribe(owner, "pointercancel", onEnd, {capture: true})
        )
    }
}
