import {int} from "@opendaw/lib-std"

export type KlangkreisVoice = {
    readonly name: string
    /** fits on a key */
    readonly short: string
    readonly tune: string
    readonly level: string
    readonly metal: "bowl" | "gong" | "cymbals"
    /** centre and radius on a surface of `Width` by `Height` */
    readonly x: number
    readonly y: number
    readonly radius: number
}

/** the eight in the order of device.rs */
export namespace KlangkreisVoices {
    export const Width = 1040
    export const Height = 316
    export const All: ReadonlyArray<KlangkreisVoice> = [
        {name: "Groß", short: "Groß", tune: "tuneLarge", level: "levelLarge", metal: "bowl", x: 358, y: 158, radius: 126},
        {name: "Mittel", short: "Mittel", tune: "tuneMedium", level: "levelMedium", metal: "bowl", x: 592, y: 176, radius: 96},
        {name: "Klein 1", short: "Kl. 1", tune: "tuneSmallA", level: "levelSmallA", metal: "bowl", x: 746, y: 82, radius: 66},
        {name: "Klein 2", short: "Kl. 2", tune: "tuneSmallB", level: "levelSmallB", metal: "bowl", x: 766, y: 236, radius: 61},
        {name: "Klein 3", short: "Kl. 3", tune: "tuneSmallC", level: "levelSmallC", metal: "bowl", x: 884, y: 96, radius: 57},
        {name: "Klein 4", short: "Kl. 4", tune: "tuneSmallD", level: "levelSmallD", metal: "bowl", x: 890, y: 228, radius: 51},
        {name: "Gong", short: "Gong", tune: "tuneGong", level: "levelGong", metal: "gong", x: 122, y: 166, radius: 100},
        {name: "Zimbeln", short: "Zimb.", tune: "tuneCymbals", level: "levelCymbals", metal: "cymbals", x: 982, y: 160, radius: 45}
    ]

    /** the voice under a point of the surface and how far from its centre, 1 is the rim */
    export const at = (x: number, y: number): { readonly voice: int, readonly distance: number } => {
        const distances = All.map(voice => Math.hypot(x - voice.x, y - voice.y) / voice.radius)
        const voice = distances.indexOf(Math.min(...distances))
        return {voice, distance: distances[voice]}
    }
}
