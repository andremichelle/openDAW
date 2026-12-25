import {int, isDefined, Optional, Procedure, Provider, Subscription, Terminable} from "@opendaw/lib-std"
import {Events} from "@opendaw/lib-dom"

/** a place on a picture in its own units */
export type StagePoint = { readonly x: number, readonly y: number }

/** how large a picture is in its own units */
export type StageSize = { readonly width: number, readonly height: number }

/** what a finger holds until it lets go */
export type StageGrip = { readonly move?: Procedure<StagePoint>, readonly end: Provider<void> }

/** a picture of a fixed size that fits any box, with a grip for every finger */
export namespace DroneStage {
    export const fit = (size: StageSize, width: number, height: number): { readonly scale: number, readonly x: number, readonly y: number } => {
        const scale = Math.min(width / size.width, height / size.height)
        return {scale, x: (width - size.width * scale) / 2, y: (height - size.height * scale) / 2}
    }

    /** `grip` says what a finger takes at a place */
    export const attach = (element: HTMLElement, size: StageSize, grip: (point: StagePoint) => Optional<StageGrip>): Subscription => {
        const fingers = new Map<int, StageGrip>()
        const pointAt = ({clientX, clientY}: PointerEvent): StagePoint => {
            const {left, top, width, height} = element.getBoundingClientRect()
            const {scale, x, y} = fit(size, width, height)
            return {x: (clientX - left - x) / scale, y: (clientY - top - y) / scale}
        }
        const end = ({pointerId}: PointerEvent) => {
            const finger = fingers.get(pointerId)
            fingers.delete(pointerId)
            finger?.end()
        }
        return Terminable.many(
            Events.subscribe(element, "pointerdown", (event: PointerEvent) => {
                if (event.button !== 0) {return}
                event.preventDefault()
                const finger = grip(pointAt(event))
                if (!isDefined(finger)) {return}
                element.setPointerCapture(event.pointerId)
                fingers.set(event.pointerId, finger)
            }),
            Events.subscribe(element, "pointermove", (event: PointerEvent) => fingers.get(event.pointerId)?.move?.(pointAt(event))),
            Events.subscribe(element, "pointerup", end),
            Events.subscribe(element, "pointercancel", end),
            Terminable.create(() => {
                fingers.forEach(finger => finger.end())
                fingers.clear()
            })
        )
    }
}
