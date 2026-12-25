import {clamp, int, unitValue} from "@opendaw/lib-std"
import {DronePads, StageBox} from "../../synth-parts/editor/DronePads"
import type {StagePoint, StageSize} from "../../synth-parts/editor/DroneStage"

/** where a finger finds the voices and the overtones */
export namespace ObertongesangField {
    /** the window has all, the device only the overtones */
    export type Layout = { readonly size: StageSize, readonly voices: ReadonlyArray<StageBox>, readonly field: StageBox }

    export const Lowest = 4
    export const Highest = 16
    /** those that make a pentatonic scale */
    export const Golden: ReadonlyArray<int> = [4, 5, 6, 8, 9, 10, 12, 16]
    export const Voices: ReadonlyArray<{ readonly name: string, readonly hint: string, readonly knobs: Readonly<Record<string, number>> }> = [
        {name: "Khöömej", hint: "rund und rau", knobs: {press: 0.8, throat: 0, trill: 0, focus: 0.75, vowel: 0.2, open: 0.8, size: 0, air: 0.06}},
        {name: "Sygyt", hint: "heller Pfiff", knobs: {press: 1, throat: 0, trill: 0, focus: 0.95, vowel: 0.05, open: 0.7, size: 0, air: 0.04}},
        {name: "Kargyraa", hint: "ganz tief", knobs: {press: 0.85, throat: 1, trill: 0, focus: 0.55, vowel: 0.35, open: 0.9, size: 0, air: 0.1}},
        {name: "Ezengileer", hint: "wie im Galopp", knobs: {press: 0.9, throat: 0, trill: 0.85, focus: 0.85, vowel: 0.15, open: 0.75, size: 0, air: 0.06}},
        {name: "Weicher Chor", hint: "ohne Kehle", knobs: {press: 0, throat: 0, trill: 0, focus: 0.65, vowel: 0.25, open: 0.8, size: 0.6, air: 0.2}}
    ]
    export const Large: Layout = {
        size: {width: 1200, height: 560},
        voices: DronePads.rows({x: 0, y: DronePads.Head, width: 236, height: 560 - DronePads.Head}, Voices.length, 10),
        field: {x: 256, y: DronePads.Head, width: 944, height: 560 - DronePads.Head}
    }
    export const Small: Layout = {size: {width: 600, height: 292}, voices: [], field: {x: 0, y: 0, width: 600, height: 292}}

    // room for the names below
    const Foot = 64
    const Top = 40

    /** the middle of the column of an overtone, between two as well */
    export const columnOf = ({x, width}: StageBox, overtone: number): number =>
        x + (overtone - Lowest + 0.5) / (Highest - Lowest + 1) * width

    export const overtoneAt = ({x, width}: StageBox, point: StagePoint): int =>
        clamp(Math.floor((point.x - x) / width * (Highest - Lowest + 1)) + Lowest, Lowest, Highest)

    /** how high the light stands, the clearer the overtone the higher */
    export const heightOf = ({y, height}: StageBox, focus: unitValue): number => y + height - Foot - focus * (height - Foot - Top)

    export const focusAt = ({y, height}: StageBox, point: StagePoint): unitValue => clamp((y + height - Foot - point.y) / (height - Foot - Top), 0, 1)
}
