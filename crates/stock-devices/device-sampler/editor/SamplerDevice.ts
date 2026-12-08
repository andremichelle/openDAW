import {int} from "@opendaw/lib-std"

// What the Sampler's editor names: filter types, LFO shapes and sync lengths, group modes
export namespace SamplerDevice {
    export const FilterTypeNames: ReadonlyArray<string> = ["Off", "LP 12", "LP 24", "HP 12"]
    export const LfoShapeNames: ReadonlyArray<string> = ["Sine", "Tri", "Saw", "Square"]
    // The note lengths a synced LFO snaps to, in bars. WASM CONTRACT: `SYNC_BARS` of the device.
    export const SyncBars: ReadonlyArray<number> = [8, 4, 2, 1, 1 / 2, 1 / 4, 1 / 6, 1 / 8, 1 / 12, 1 / 16, 1 / 24, 1 / 32]
    export const SyncNames: ReadonlyArray<string> =
        ["8 bars", "4 bars", "2 bars", "1 bar", "1/2", "1/4", "1/6", "1/8", "1/12", "1/16", "1/24", "1/32"]
    export const RoundRobinNames: ReadonlyArray<string> = ["Together", "In Turn", "Random"]
    export const TriggerNames: ReadonlyArray<string> = ["Attack", "Release"]
    // for each voice the row of its zone (zones ordered by uuid) and its read position in frames, -1 ends the list
    export const PositionsKey = 1001

    // the note length nearest to a rate at this tempo, compared as musical intervals
    export const syncIndex = (hertz: number, bpm: number): int => {
        const distance = (bars: number): number => Math.abs(Math.log2(bpm / 240.0 / bars / hertz))
        return SyncBars.reduce((nearest, bars, index, all) => distance(bars) < distance(all[nearest]) ? index : nearest, 0)
    }
}
