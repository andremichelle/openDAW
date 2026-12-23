import {isDefined, Optional} from "@opendaw/lib-std"

// Wheel events made from two fingers: their deltas are exact pixels and a pinch carries its exact scale.
export namespace TouchWheel {
    const scales = new WeakMap<WheelEvent, number>()

    export const pan = (clientX: number, clientY: number, deltaX: number, deltaY: number): WheelEvent =>
        create({clientX, clientY, deltaX, deltaY}, 0.0)

    // ctrlKey is what a trackpad pinch reports, so every view that zooms already listens to it
    export const zoom = (clientX: number, clientY: number, scale: number): WheelEvent =>
        create({clientX, clientY, ctrlKey: true}, scale)

    export const scaleOf = (event: WheelEvent): Optional<number> => scales.get(event)

    export const isTouch = (event: WheelEvent): boolean => isDefined(scales.get(event))

    const create = (init: WheelEventInit, scale: number): WheelEvent => {
        const event = new WheelEvent("wheel", {bubbles: true, cancelable: true, composed: true, ...init})
        scales.set(event, scale)
        return event
    }
}
