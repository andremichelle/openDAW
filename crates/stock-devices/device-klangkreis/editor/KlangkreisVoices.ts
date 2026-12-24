import {int} from "@opendaw/lib-std"

export type KlangkreisVoice = {
    readonly name: string
    /** of its lowest tone, untuned */
    readonly hertz: number
    readonly tune: string
    readonly level: string
    /** how strongly the stick rubs it by itself */
    readonly sing: string
    readonly metal: "bowl" | "gong" | "cymbals"
    /** of its light, as red, green and blue */
    readonly color: string
    /** centre and radius on a lake of `Width` by `Height` */
    readonly x: number
    readonly y: number
    readonly radius: number
}

/** the eight in the order of device.rs, which knows their places and frequencies too */
export namespace KlangkreisVoices {
    export const Width = 1040
    export const Height = 500
    /** how fast a wave crosses the lake, per second */
    export const WaveSpeed = 260
    export const All: ReadonlyArray<KlangkreisVoice> = [
        {name: "Groß", hertz: 130.81, tune: "tuneLarge", level: "levelLarge", sing: "singLarge", metal: "bowl", color: "255, 184, 77", x: 520, y: 258, radius: 128},
        {name: "Mittel", hertz: 196, tune: "tuneMedium", level: "levelMedium", sing: "singMedium", metal: "bowl", color: "255, 133, 92", x: 300, y: 160, radius: 96},
        {name: "Klein 1", hertz: 329.63, tune: "tuneSmallA", level: "levelSmallA", sing: "singSmallA", metal: "bowl", color: "120, 224, 143", x: 742, y: 128, radius: 76},
        {name: "Klein 2", hertz: 392, tune: "tuneSmallB", level: "levelSmallB", sing: "singSmallB", metal: "bowl", color: "84, 208, 224", x: 722, y: 374, radius: 72},
        {name: "Klein 3", hertz: 440, tune: "tuneSmallC", level: "levelSmallC", sing: "singSmallC", metal: "bowl", color: "112, 161, 255", x: 920, y: 176, radius: 64},
        {name: "Klein 4", hertz: 587.33, tune: "tuneSmallD", level: "levelSmallD", sing: "singSmallD", metal: "bowl", color: "178, 132, 255", x: 898, y: 356, radius: 58},
        {name: "Gong", hertz: 65.41, tune: "tuneGong", level: "levelGong", sing: "singGong", metal: "gong", color: "240, 92, 92", x: 134, y: 344, radius: 106},
        {name: "Zimbeln", hertz: 2093, tune: "tuneCymbals", level: "levelCymbals", sing: "singCymbals", metal: "cymbals", color: "255, 240, 176", x: 346, y: 394, radius: 50}
    ]

    /** the voice under a point of the lake and how far from its centre, 1 is the rim */
    export const at = (x: number, y: number): { readonly voice: int, readonly distance: number } => {
        const distances = All.map(voice => Math.hypot(x - voice.x, y - voice.y) / voice.radius)
        const voice = distances.indexOf(Math.min(...distances))
        return {voice, distance: distances[voice]}
    }
}
