import {int} from "@opendaw/lib-std"

export type KlangkreisVoice = {
    readonly name: string
    /** of its lowest tone, untuned */
    readonly hertz: number
    /** noise has no tone to name or to tune others to */
    readonly pitched: boolean
    readonly tune: string
    readonly level: string
    /** how strongly the stick rubs it by itself */
    readonly sing: string
    readonly look: "bowl" | "gong" | "cymbals" | "crystal" | "strings" | "rain" | "ocean" | "chimes" | "drum"
    /** of its light, as red, green and blue */
    readonly color: string
    /** centre and radius on a lake of `Width` by `Height` */
    readonly x: number
    readonly y: number
    readonly radius: number
}

/** all in the order of device.rs, which knows their places and frequencies too */
export namespace KlangkreisVoices {
    export const Width = 1200
    export const Height = 590
    /** how fast a wave crosses the lake, per second */
    export const WaveSpeed = 300
    export const All: ReadonlyArray<KlangkreisVoice> = [
        {name: "Groß", hertz: 130.81, pitched: true, tune: "tuneLarge", level: "levelLarge", sing: "singLarge", look: "bowl", color: "255, 184, 77", x: 600, y: 300, radius: 122},
        {name: "Mittel", hertz: 196, pitched: true, tune: "tuneMedium", level: "levelMedium", sing: "singMedium", look: "bowl", color: "255, 133, 92", x: 347, y: 174, radius: 94},
        {name: "Klein 1", hertz: 329.63, pitched: true, tune: "tuneSmallA", level: "levelSmallA", sing: "singSmallA", look: "bowl", color: "120, 224, 143", x: 850, y: 130, radius: 74},
        {name: "Klein 2", hertz: 392, pitched: true, tune: "tuneSmallB", level: "levelSmallB", sing: "singSmallB", look: "bowl", color: "84, 208, 224", x: 835, y: 430, radius: 70},
        {name: "Klein 3", hertz: 440, pitched: true, tune: "tuneSmallC", level: "levelSmallC", sing: "singSmallC", look: "bowl", color: "112, 161, 255", x: 1033, y: 231, radius: 62},
        {name: "Klein 4", hertz: 587.33, pitched: true, tune: "tuneSmallD", level: "levelSmallD", sing: "singSmallD", look: "bowl", color: "178, 132, 255", x: 1010, y: 480, radius: 56},
        {name: "Gong", hertz: 65.41, pitched: true, tune: "tuneGong", level: "levelGong", sing: "singGong", look: "gong", color: "240, 92, 92", x: 118, y: 426, radius: 104},
        {name: "Zimbeln", hertz: 1567.98, pitched: true, tune: "tuneCymbals", level: "levelCymbals", sing: "singCymbals", look: "cymbals", color: "255, 240, 176", x: 330, y: 480, radius: 50},
        {name: "Monochord", hertz: 65.41, pitched: true, tune: "tuneMonochord", level: "levelMonochord", sing: "singMonochord", look: "strings", color: "214, 150, 96", x: 180, y: 245, radius: 68},
        {name: "Kristall", hertz: 261.63, pitched: true, tune: "tuneCrystal", level: "levelCrystal", sing: "singCrystal", look: "crystal", color: "214, 236, 255", x: 700, y: 510, radius: 66},
        {name: "Regenmacher", hertz: 2600, pitched: false, tune: "tuneRain", level: "levelRain", sing: "singRain", look: "rain", color: "126, 214, 178", x: 90, y: 110, radius: 62},
        {name: "Meerestrommel", hertz: 2000, pitched: false, tune: "tuneOcean", level: "levelOcean", sing: "singOcean", look: "ocean", color: "92, 178, 232", x: 1112, y: 364, radius: 72},
        {name: "Klangspiel", hertz: 523.25, pitched: true, tune: "tuneChimes", level: "levelChimes", sing: "singChimes", look: "chimes", color: "236, 206, 140", x: 600, y: 80, radius: 58},
        {name: "Trommel", hertz: 98, pitched: true, tune: "tuneDrum", level: "levelDrum", sing: "singDrum", look: "drum", color: "232, 158, 118", x: 480, y: 500, radius: 70}
    ]

    /** the voice under a point of the lake and how far from its centre, 1 is the rim */
    export const at = (x: number, y: number): { readonly voice: int, readonly distance: number } => {
        const distances = All.map(voice => Math.hypot(x - voice.x, y - voice.y) / voice.radius)
        const voice = distances.indexOf(Math.min(...distances))
        return {voice, distance: distances[voice]}
    }
}
