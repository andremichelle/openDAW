import {StudioPreferences} from "@opendaw/studio-core"
import {WheelScaling} from "@/ui/timeline/WheelScaling"
import {TouchWheel} from "@/ui/TouchWheel"

export namespace WheelScrolling {
    export const speed = (): number => StudioPreferences.settings.pointer["wheel-scroll-speed"] / 100.0

    export const x = (event: WheelEvent): number => TouchWheel.isTouch(event) ? event.deltaX : WheelScaling.pixels(event.deltaX, event.deltaMode) * speed()

    export const y = (event: WheelEvent): number => TouchWheel.isTouch(event) ? event.deltaY : WheelScaling.pixels(event.deltaY, event.deltaMode) * speed()
}
