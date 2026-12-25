import {clamp, int, unitValue} from "@opendaw/lib-std"
import {DronePads, StageBox} from "../../synth-parts/editor/DronePads"
import type {StagePoint, StageSize} from "../../synth-parts/editor/DroneStage"

/** where a finger finds the rhythms, the mouth and the calls */
export namespace DidgeridooField {
    /** the window has all, the device leaves the rhythms to a list */
    export type Layout = {
        readonly size: StageSize
        readonly rhythms: ReadonlyArray<StageBox>
        /** slower, the name of the speed and faster */
        readonly speed: ReadonlyArray<StageBox>
        readonly mouth: StageBox
        readonly calls: ReadonlyArray<StageBox>
    }

    export const Rhythms: ReadonlyArray<string> = ["Ohne Rhythmus", "Wellen", "Dreier", "Galopp", "Herzschlag", "Traumzeit"]
    // how many beats a cycle lasts
    export const Speeds: ReadonlyArray<string> = ["Sehr langsam", "Langsam", "Mittel", "Schnell", "Sehr schnell"]
    /** the first is number 1 for the device */
    export const Calls: ReadonlyArray<string> = ["Dingo", "Kookaburra", "Frosch", "Horn"]

    const Body = 560 - DronePads.Head

    export const Large: Layout = {
        size: {width: 1200, height: 560},
        rhythms: DronePads.rows({x: 0, y: DronePads.Head, width: 236, height: Body - 80}, Rhythms.length, 8),
        speed: [
            {x: 0, y: 496, width: 52, height: 64}, {x: 58, y: 496, width: 120, height: 64}, {x: 184, y: 496, width: 52, height: 64}
        ],
        mouth: {x: 256, y: DronePads.Head, width: 704, height: Body},
        calls: DronePads.rows({x: 980, y: DronePads.Head, width: 220, height: Body}, Calls.length, 10)
    }
    export const Small: Layout = {
        size: {width: 600, height: 292}, rhythms: [], speed: [],
        mouth: {x: 0, y: 0, width: 424, height: 292},
        calls: DronePads.rows({x: 436, y: 0, width: 164, height: 292}, Calls.length, 8)
    }

    const Edge = 46

    export const tongueAt = ({x, width}: StageBox, point: StagePoint): unitValue => clamp((point.x - x - Edge) / (width - 2 * Edge), 0, 1)
    export const openAt = ({y, height}: StageBox, point: StagePoint): unitValue => clamp((point.y - y - Edge) / (height - 2 * Edge), 0, 1)
    export const placeOf = ({x, y, width, height}: StageBox, tongue: unitValue, open: unitValue): StagePoint =>
        ({x: x + Edge + tongue * (width - 2 * Edge), y: y + Edge + open * (height - 2 * Edge)})

    export const indexAt = (boxes: ReadonlyArray<StageBox>, point: StagePoint): int => boxes.findIndex(box => DronePads.contains(box, point))
}
