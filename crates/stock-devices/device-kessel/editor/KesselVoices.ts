import {int} from "@opendaw/lib-std"

export type KesselVoice = {
    readonly short: string
    readonly name: string
    /** the keys of its sounds, as pattern.rs has them */
    readonly keys: readonly [int, int]
    readonly knobs: ReadonlyArray<string>
    readonly sound?: { readonly path: string, readonly names: readonly [string, string] }
}

// in the order of the step bits
export namespace KesselVoices {
    export const All: ReadonlyArray<KesselVoice> = [
        {short: "BD", name: "Bass Drum", keys: [36, 36], knobs: ["kickLevel", "kickTune", "kickTone", "kickDecay"]},
        {short: "SD", name: "Snare Drum", keys: [38, 38], knobs: ["snareLevel", "snareTone", "snareSnappy"]},
        {short: "LT", name: "Low Tom", keys: [41, 64], knobs: ["lowLevel", "lowTune"], sound: {path: "lowSound", names: ["Tom", "Conga"]}},
        {short: "MT", name: "Mid Tom", keys: [45, 63], knobs: ["midLevel", "midTune"], sound: {path: "midSound", names: ["Tom", "Conga"]}},
        {short: "HT", name: "High Tom", keys: [48, 62], knobs: ["highLevel", "highTune"], sound: {path: "highSound", names: ["Tom", "Conga"]}},
        {short: "RS", name: "Rim Shot", keys: [37, 75], knobs: ["rimLevel"], sound: {path: "rimSound", names: ["Rim", "Clave"]}},
        {short: "CP", name: "Clap", keys: [39, 70], knobs: ["clapLevel"], sound: {path: "clapSound", names: ["Clap", "Marac."]}},
        {short: "CB", name: "Cowbell", keys: [56, 56], knobs: ["bellLevel"]},
        {short: "CY", name: "Cymbal", keys: [49, 49], knobs: ["cymbalLevel", "cymbalTone", "cymbalDecay"]},
        {short: "OH", name: "Open Hat", keys: [46, 46], knobs: ["openLevel", "openDecay"]},
        {short: "CH", name: "Closed Hat", keys: [42, 42], knobs: ["closedLevel"]}
    ]
    /** the lane after the voices, it lifts every hit of its steps */
    export const Accent: int = All.length
    export const PlainVelocity = 0.6
}
