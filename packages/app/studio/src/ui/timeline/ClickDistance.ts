import {Client} from "@opendaw/lib-std"

export namespace ClickDistance {
    const MaxPixels = 5

    export const exceeded = (from: Client, to: Client): boolean =>
        Math.hypot(to.clientX - from.clientX, to.clientY - from.clientY) > MaxPixels
}
