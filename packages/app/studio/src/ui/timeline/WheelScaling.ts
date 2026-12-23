import {clamp, isDefined} from "@opendaw/lib-std"
import {Events} from "@opendaw/lib-dom"
import {StudioPreferences, TimelineRange} from "@opendaw/studio-core"
import {TouchWheel} from "@/ui/TouchWheel"
import {TouchGestures} from "@/ui/TouchGestures"

export namespace WheelScaling {
    const DeltaModeToPixels: ReadonlyArray<number> = [1.0, 33.0, 400.0]
    const QuantumFloor = 2.0
    const QuantumDecayMs = 300.0
    const StepPerTick = 0.1

    // Devices report wildly different deltas per notch, so we track the largest recent
    // magnitude (decaying between gestures) and express any event as a fraction of it.
    const calibration = {quantum: 0.0, time: 0.0}

    export const pixels = (delta: number, deltaMode: number): number => delta * (DeltaModeToPixels.at(deltaMode) ?? 1.0)

    export const pixelsOf = (event: WheelEvent): number => pixels(event.deltaY, event.deltaMode)

    export const scaleOf = (event: WheelEvent): number => {
        const touchScale = TouchWheel.scaleOf(event)
        if (isDefined(touchScale)) {return touchScale}
        const delta = pixelsOf(event)
        if (delta === 0.0) {return 0.0}
        const time = performance.now()
        const decayed = calibration.quantum * Math.exp((calibration.time - time) / QuantumDecayMs)
        calibration.quantum = Math.max(Math.abs(delta), decayed, QuantumFloor)
        calibration.time = time
        const speed = StudioPreferences.settings.pointer["wheel-zoom-speed"] / 100.0
        return delta / calibration.quantum * StepPerTick * speed
    }

    export const apply = (element: Element, range: TimelineRange, event: WheelEvent): void => {
        const rect = element.getBoundingClientRect()
        // Before the first layout pass the range has no width yet, which maps any x far outside
        // the visible interval and makes scaleBy jump away from the pointer.
        const anchor = clamp(range.xToValue(event.clientX - rect.left), range.min, range.max)
        range.scaleBy(scaleOf(event), anchor)
    }

    export const install = (element: Element, range: TimelineRange) => {
        TouchGestures.enable(element)
        return Events.subscribe(element, "wheel", (event: WheelEvent) => {
            event.preventDefault()
            if (TouchWheel.isTouch(event) && !event.ctrlKey) {
                range.moveUnitBy(event.deltaX * range.unitsPerPixel)
                return
            }
            apply(element, range, event)
        }, {passive: false})
    }
}
