import {int} from "@opendaw/lib-std"

export type HandpanScale = { readonly name: string, readonly hint: string, readonly steps: ReadonlyArray<int> }

/** what the nine fields are tuned to. WASM CONTRACT: the scales and pure intervals of device.rs */
export namespace HandpanScales {
    export const Base = 146.83
    export const All: ReadonlyArray<HandpanScale> = [
        {name: "Kurd", hint: "sanft, nachdenklich", steps: [0, 7, 8, 10, 12, 14, 15, 17, 19]},
        {name: "Keltisch", hint: "weit und offen", steps: [0, 7, 10, 12, 14, 15, 17, 19, 22]},
        {name: "Pygmy", hint: "verträumt", steps: [0, 2, 3, 7, 10, 12, 14, 15, 19]},
        {name: "Pentatonik", hint: "passt immer", steps: [0, 7, 10, 12, 15, 17, 19, 22, 24]},
        {name: "Dur", hint: "hell und fröhlich", steps: [0, 5, 7, 9, 11, 12, 14, 16, 19]},
        {name: "Hijaz", hint: "orientalisch", steps: [0, 7, 8, 11, 12, 14, 15, 17, 19]}
    ]
    const Pure: ReadonlyArray<number> = [1, 16 / 15, 9 / 8, 6 / 5, 5 / 4, 4 / 3, 45 / 32, 3 / 2, 8 / 5, 5 / 3, 16 / 9, 15 / 8]

    /** how much higher than the lowest tone a field sounds */
    export const ratioOf = (scale: int, field: int): number => {
        const steps = All[scale].steps[field]
        return Pure[steps % 12] * 2 ** Math.floor(steps / 12)
    }
}
