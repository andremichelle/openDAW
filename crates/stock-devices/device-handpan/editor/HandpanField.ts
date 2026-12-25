import {int} from "@opendaw/lib-std"
import {DronePads, StageBox} from "../../synth-parts/editor/DronePads"
import type {StagePoint, StageSize} from "../../synth-parts/editor/DroneStage"
import {HandpanScales} from "./HandpanScales"

/** an oval place on the stage */
export type Oval = StagePoint & { readonly radiusX: number, readonly radiusY: number }

/** where a finger finds the two instruments, the scales and the nine fields */
export namespace HandpanField {
    /** the window has all, the device leaves the scales to a list */
    export type Layout = {
        readonly size: StageSize
        readonly kinds: ReadonlyArray<StageBox>
        readonly scales: ReadonlyArray<StageBox>
        readonly body: Oval
    }

    export const Count = 9
    // a finger may miss a field a little
    const Reach = 1.2

    export const Large: Layout = {
        size: {width: 1200, height: 560},
        kinds: DronePads.rows({x: 0, y: DronePads.Head, width: 236, height: 116}, 2, 8),
        scales: DronePads.rows({x: 0, y: 200, width: 236, height: 360}, HandpanScales.All.length, 7),
        body: {x: 728, y: 302, radiusX: 462, radiusY: 256}
    }
    export const Small: Layout = {
        size: {width: 600, height: 292},
        kinds: [{x: 0, y: 0, width: 104, height: 38}, {x: 496, y: 0, width: 104, height: 38}],
        scales: [],
        body: {x: 300, y: 146, radiusX: 294, radiusY: 142}
    }

    /** the lowest in the middle, the others climb from the front to the back and from side to side */
    export const fieldOf = ({x, y, radiusX, radiusY}: Oval, field: int): Oval => {
        if (field === 0) {return {x, y, radiusX: radiusX * 0.235, radiusY: radiusY * 0.255}}
        const row = (field - 1) >> 1
        const side = field % 2 === 1 ? -1 : 1
        const angle = (row * 2 + 1) * Math.PI / 8
        const size = 1 - row * 0.09
        return {
            x: x + side * Math.sin(angle) * radiusX * 0.7, y: y + Math.cos(angle) * radiusY * 0.7,
            radiusX: radiusX * 0.185 * size, radiusY: radiusY * 0.215 * size
        }
    }

    /** 0 in its middle and 1 on its rim */
    export const distance = ({x, y, radiusX, radiusY}: Oval, point: StagePoint): number =>
        Math.hypot((point.x - x) / radiusX, (point.y - y) / radiusY)

    /** the field under a finger or -1 */
    export const indexAt = (body: Oval, point: StagePoint): int => {
        const distances = Array.from({length: Count}, (_, field) => distance(fieldOf(body, field), point))
        const nearest = Math.min(...distances)
        return nearest <= Reach ? distances.indexOf(nearest) : -1
    }
}
