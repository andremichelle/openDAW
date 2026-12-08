import {int} from "@opendaw/lib-std"

// Euclid's constants the editor shares with the device (device-euclid/src)
export namespace Euclid {
    export const Patterns = 8
    export const Off = -1
    export const MaxLanes = 127
    export const MaxSteps = 32
    export const MinRepeats = 2
    export const MaxRepeats = 8
    // WASM CONTRACT: the broadcast of the active and the waiting pattern (device-euclid STATE)
    export const StateKey = 0xFFF
    export const NoPattern = -2
    export const LaneBox = "EuclidLaneBox"
    // the note values of a lane's rate: 1/4, 1/8, 1/16, 1/32, each straight, triplet, dotted
    export const Values: ReadonlyArray<string> = ["1/4", "1/8", "1/16", "1/32"]
        .flatMap(name => [name, `${name}T`, `${name}.`])
    export const ValueQuarters: ReadonlyArray<number> = [1, 0.5, 0.25, 0.125]
        .flatMap(quarters => [quarters, quarters * 2.0 / 3.0, quarters * 1.5])
    export const GlobalFactors: ReadonlyArray<number> = [0.25, 0.5, 1, 2, 4]
    export const Gates: ReadonlyArray<string> = ["Step", "Next hit"]
    export const RhythmKeys = ["steps", "pulses", "rotate", "rate", "accents", "accentRotate", "bursts", "burstRotate",
        "repeats", "fade"] as const
    export const FlagKeys = ["mute", "solo"] as const

    // the suffix of a pattern's fields in a lane box ("stepsA" to "stepsH")
    export const suffixOf = (pattern: int): string => String.fromCharCode(65 + pattern)
}
