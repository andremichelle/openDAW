import {clamp, Range, Subscription, unitValue} from "@opendaw/lib-std"
import {Events} from "@opendaw/lib-dom"

// the visible part of the sample, view state only
export namespace WaveformZoom {
    export const MinimumFrames = 1024

    const MaxStep = 0.25

    export const toUnit = (range: Range, position: unitValue): number => (position - range.min) / range.length

    export const toPosition = (range: Range, unit: number): number => range.min + unit * range.length

    export const isZoomed = (range: Range): boolean => range.length < 1.0

    // unzoomed, a horizontal scroll stays with the device panel
    export const attach = (element: Element, range: Range): Subscription =>
        Events.subscribe(element, "wheel", (event: WheelEvent) => {
            const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY)
            const delta = horizontal ? event.deltaX : event.deltaY
            const {left, width} = element.getBoundingClientRect()
            if (width === 0) {return}
            if (event.ctrlKey || event.shiftKey) {
                range.scaleBy(clamp(delta * 0.01, -MaxStep, MaxStep),
                    clamp(toPosition(range, (event.clientX - left) / width), range.min, range.max))
            } else if (isZoomed(range) && (event.altKey || horizontal)) {
                range.moveBy(delta / width * range.length)
            } else {return}
            event.preventDefault()
            event.stopPropagation()
        }, {passive: false})
}
