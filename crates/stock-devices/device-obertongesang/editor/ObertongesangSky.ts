import {clamp, int} from "@opendaw/lib-std"
import type {StagePoint} from "../../synth-parts/editor/DroneStage"

/** where the overtones stand as stars, and the mouth below them */
export namespace ObertongesangSky {
    const [CenterX, CenterY, RadiusX, RadiusY] = [600, 520, 530, 445]
    const [From, Range] = [Math.PI * 1.06, Math.PI * 0.88]

    export const Lowest = 4
    export const Highest = 16
    /** those that make a pentatonic scale */
    export const Golden: ReadonlyArray<int> = [4, 5, 6, 8, 9, 10, 12, 16]
    export const Mouth = {x: 600, y: 385, width: 280, height: 120} as const
    export const Vowels: ReadonlyArray<string> = ["u", "o", "a", "e", "i"]

    /** the place of an overtone, between two stars as well */
    export const placeOf = (overtone: number): StagePoint => {
        const angle = From + (overtone - Lowest) / (Highest - Lowest) * Range
        return {x: CenterX + Math.cos(angle) * RadiusX, y: CenterY + Math.sin(angle) * RadiusY}
    }

    /** whether a finger is on the arc and not in it */
    export const isSky = ({x, y}: StagePoint): boolean => Math.hypot((x - CenterX) / RadiusX, (y - CenterY) / RadiusY) > 0.8

    /** the star next to a finger */
    export const overtoneAt = ({x, y}: StagePoint): int => {
        const angle = Math.atan2((y - CenterY) / RadiusY, (x - CenterX) / RadiusX)
        // below the horizon the left side ends at the first star and the right one at the last
        const turned = angle < Math.PI / 2 && angle > -Math.PI ? angle + Math.PI * 2 : angle
        return clamp(Math.round(Lowest + (turned - From) / Range * (Highest - Lowest)), Lowest, Highest)
    }
}
