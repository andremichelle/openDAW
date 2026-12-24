import {Events} from "@opendaw/lib-dom"
import {WheelScrolling} from "@/ui/timeline/WheelScrolling"
import {TimelineRange} from "@opendaw/studio-core"
import {WheelScaling} from "@/ui/timeline/WheelScaling"
import {WheelAxis} from "@/ui/timeline/WheelAxis"
import {TouchWheel} from "@/ui/TouchWheel"
import {TouchGestures} from "@/ui/TouchGestures"

export const moveByWheelPixels = (range: TimelineRange, event: WheelEvent): void =>
    range.moveUnitBy(WheelScrolling.y(event) * range.unitsPerPixel)

// The factor is what a wheel moves per pixel, two fingers keep the content right below them
export const moveByWheelX = (range: TimelineRange, event: WheelEvent, factor: number): void =>
    TouchWheel.isTouch(event)
        ? range.moveUnitBy(event.deltaX * range.unitsPerPixel)
        : range.moveBy(WheelScrolling.x(event) * factor)

export const attachWheelScroll = (element: Element, range: TimelineRange) => {
    TouchGestures.enable(element)
    return Events.subscribe(element, "wheel", (event: WheelEvent) => {
        if (event.ctrlKey || event.shiftKey) {
            event.preventDefault()
            event.stopPropagation()
            WheelScaling.apply(element, range, event)
            return
        }
        if (event.altKey) {
            event.preventDefault()
            event.stopPropagation()
            moveByWheelPixels(range, event)
            return
        }
        if (WheelAxis.of(event) === "horizontal") {
            event.preventDefault()
            moveByWheelX(range, event, 0.0001)
        }
    }, {passive: false})
}
