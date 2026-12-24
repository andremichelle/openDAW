import {int} from "@opendaw/lib-std"

type ExamplePart = {
    /** one of the built in sounds, from 1 */
    readonly sample: int
    readonly steps: string
    /** what differs from a plain part */
    readonly knobs?: Readonly<Record<string, number>>
    readonly switches?: ReadonlyArray<string>
}

/** ten parts, x is a hit */
export type SchnipselExample = {
    readonly name: string
    readonly parts: ReadonlyArray<ExamplePart>
    readonly swing?: number
    readonly bass?: number
    readonly treble?: number
    readonly reverbMix?: number
}

export const SchnipselExamples: ReadonlyArray<SchnipselExample> = [
    {
        name: "House", reverbMix: 0.25, parts: [
            {sample: 1, steps: "x...x...x...x...", knobs: {Level: 0.95}},
            {sample: 2, steps: "................", switches: ["Reverb"]},
            {sample: 3, steps: "....x.......x...", switches: ["Reverb"]},
            {sample: 4, steps: ".......x......x.", knobs: {Level: 0.5, Pan: -0.3}},
            {sample: 5, steps: "................"},
            {sample: 6, steps: "x.xxx.xxx.xxx.xx", knobs: {Level: 0.4, Pan: 0.3}},
            {sample: 7, steps: "..x..x....x..x..", knobs: {Level: 0.75, Decay: 0.55}},
            {sample: 8, steps: "...x......x.....", knobs: {Level: 0.55, HiCut: 0.7}, switches: ["Reverb"]},
            {sample: 9, steps: "x..x..x.x..x..x.", knobs: {Level: 0.45}},
            {sample: 10, steps: "..x...x...x...x.", knobs: {Level: 0.5, Decay: 0.6}}
        ]
    },
    {
        name: "Boom Bap", swing: 0.28, treble: -2, parts: [
            {sample: 11, steps: "x.....x..xx.....", knobs: {Level: 0.95}},
            {sample: 13, steps: "....x.......x...", knobs: {Level: 0.8}, switches: ["Reverb"]},
            {sample: 14, steps: "............x...", knobs: {Level: 0.55}, switches: ["Reverb"]},
            {sample: 4, steps: ".............x..", knobs: {Level: 0.4}},
            {sample: 16, steps: "...x...........x", knobs: {Level: 0.45, Pan: 0.4}},
            {sample: 6, steps: "................"},
            {sample: 7, steps: "x.....x...x.....", knobs: {Level: 0.7, Speed: -5, Decay: 0.6}},
            {sample: 8, steps: "x...............", knobs: {Level: 0.45, HiCut: 0.55, Speed: -3}, switches: ["Reverb"]},
            {sample: 9, steps: "x.x.x.x.x.x.x...", knobs: {Level: 0.45}},
            {sample: 10, steps: "..............x.", knobs: {Level: 0.45}}
        ]
    },
    {
        name: "Techno", bass: 2, reverbMix: 0.35, parts: [
            {sample: 12, steps: "x...x...x...x...", knobs: {Level: 0.9}},
            {sample: 2, steps: "................"},
            {sample: 3, steps: "............x...", knobs: {Level: 0.6}, switches: ["Reverb"]},
            {sample: 4, steps: "..x..x..x..x..x.", knobs: {Level: 0.5, Pan: 0.35}},
            {sample: 5, steps: ".............xx.", knobs: {Level: 0.55, Speed: -4}, switches: ["Reverb"]},
            {sample: 20, steps: "..........x.....", knobs: {Level: 0.4}, switches: ["Reverse", "Reverb"]},
            {sample: 7, steps: ".xxx.xxx.xxx.xxx", knobs: {Level: 0.6, Decay: 0.4, HiCut: 0.6}},
            {sample: 19, steps: "......x.........", knobs: {Level: 0.4, Speed: -7}, switches: ["Reverb"]},
            {sample: 9, steps: "xxxxxxxxxxxxxxxx", knobs: {Level: 0.35}},
            {sample: 10, steps: "..x...x...x...x.", knobs: {Level: 0.5, Decay: 0.55}}
        ]
    },
    {
        name: "Electro", parts: [
            {sample: 1, steps: "x..x......x..x..", knobs: {Level: 0.95}},
            {sample: 2, steps: "....x.......x...", switches: ["Reverb"]},
            {sample: 3, steps: "............x...", knobs: {Level: 0.6}},
            {sample: 15, steps: "x.x..x..x.x..x..", knobs: {Level: 0.4, Pan: 0.3}},
            {sample: 5, steps: "..............xx", knobs: {Speed: 3}},
            {sample: 16, steps: "..x...x..x......", knobs: {Level: 0.5, Pan: -0.4}},
            {sample: 7, steps: "x.xx..x.x.xx..x.", knobs: {Level: 0.65, Decay: 0.45}},
            {sample: 18, steps: "x.....x.....x...", knobs: {Level: 0.5, Speed: 3}, switches: ["Reverb"]},
            {sample: 9, steps: "x.xxx.xxx.xxx.xx", knobs: {Level: 0.4}},
            {sample: 10, steps: "................"}
        ]
    }
]
