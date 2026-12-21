import {StudioPreferences} from "@opendaw/studio-core"
import {WheelScaling} from "@/ui/timeline/WheelScaling"

export namespace WheelScrolling {
    export const speed = (): number => StudioPreferences.settings.pointer["wheel-scroll-speed"] / 100.0

    export const x = (event: WheelEvent): number => WheelScaling.pixels(event.deltaX, event.deltaMode) * speed()

    export const y = (event: WheelEvent): number => WheelScaling.pixels(event.deltaY, event.deltaMode) * speed()
}
