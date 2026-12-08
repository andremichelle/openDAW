import {Func, int, Nullable} from "@opendaw/lib-std"
import {Harmony, MidiKeys} from "@opendaw/lib-dsp"

// Scale Matrix's mapping: the scale index of the custom grid, its mute offset, and where an input pitch class goes
export namespace ScaleMatrix {
    export const CustomScale: int = MidiKeys.StockScales.length
    export const Mute: int = 12

    export const keyOf = (root: int, scale: int): Harmony.Key =>
        ({root, bits: MidiKeys.StockScales.at(scale)?.bits ?? 0xFFF})

    // `offsetAt` reads the custom grid's offset of a step above the root
    export const outputClass = (input: int, key: Harmony.Key, isCustom: boolean, offsetAt: Func<int, int>): Nullable<int> => {
        if (!isCustom) {return ((Harmony.quantise(60 + input, key) - 60) % 12 + 12) % 12}
        const offset = offsetAt(((input - key.root) % 12 + 12) % 12)
        return offset === Mute ? null : ((input + offset) % 12 + 12) % 12
    }
}
