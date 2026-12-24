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
            {sample: 11, steps: "................", switches: ["Reverb"]},
            {sample: 31, steps: "....x.......x...", switches: ["Reverb"]},
            {sample: 61, steps: ".......x......x.", knobs: {Level: 0.5, Pan: -0.3}},
            {sample: 21, steps: "................"},
            {sample: 66, steps: "x.xxx.xxx.xxx.xx", knobs: {Level: 0.4, Pan: 0.3}},
            {sample: 74, steps: "..x..x....x..x..", knobs: {Level: 0.75, Decay: 0.55}},
            {sample: 103, steps: "...x......x.....", knobs: {Level: 0.55, HiCut: 0.7}, switches: ["Reverb"]},
            {sample: 41, steps: "x..x..x.x..x..x.", knobs: {Level: 0.45}},
            {sample: 46, steps: "..x...x...x...x.", knobs: {Level: 0.5, Decay: 0.6}}
        ]
    },
    {
        name: "Boom Bap", swing: 0.28, treble: -2, parts: [
            {sample: 2, steps: "x.....x..xx.....", knobs: {Level: 0.95}},
            {sample: 14, steps: "....x.......x...", knobs: {Level: 0.8}, switches: ["Reverb"]},
            {sample: 37, steps: "............x...", knobs: {Level: 0.55}, switches: ["Reverb"]},
            {sample: 61, steps: ".............x..", knobs: {Level: 0.4}},
            {sample: 63, steps: "...x...........x", knobs: {Level: 0.45, Pan: 0.4}},
            {sample: 66, steps: "................"},
            {sample: 78, steps: "x.....x...x.....", knobs: {Level: 0.8}},
            {sample: 82, steps: "x...............", knobs: {Level: 0.55, HiCut: 0.7}, switches: ["Reverb"]},
            {sample: 41, steps: "x.x.x.x.x.x.x...", knobs: {Level: 0.45}},
            {sample: 46, steps: "..............x.", knobs: {Level: 0.45}}
        ]
    },
    {
        name: "Techno", bass: 2, reverbMix: 0.35, parts: [
            {sample: 3, steps: "x...x...x...x...", knobs: {Level: 0.9}},
            {sample: 11, steps: "................"},
            {sample: 31, steps: "............x...", knobs: {Level: 0.6}, switches: ["Reverb"]},
            {sample: 61, steps: "..x..x..x..x..x.", knobs: {Level: 0.5, Pan: 0.35}},
            {sample: 21, steps: ".............xx.", knobs: {Level: 0.55, Speed: -4}, switches: ["Reverb"]},
            {sample: 70, steps: "..........x.....", knobs: {Level: 0.4}, switches: ["Reverse", "Reverb"]},
            {sample: 74, steps: ".xxx.xxx.xxx.xxx", knobs: {Level: 0.6, Decay: 0.4, HiCut: 0.6}},
            {sample: 118, steps: "......x.........", knobs: {Level: 0.4, Speed: -7}, switches: ["Reverb"]},
            {sample: 41, steps: "xxxxxxxxxxxxxxxx", knobs: {Level: 0.35}},
            {sample: 46, steps: "..x...x...x...x.", knobs: {Level: 0.5, Decay: 0.55}}
        ]
    },
    {
        name: "Electro", parts: [
            {sample: 1, steps: "x..x......x..x..", knobs: {Level: 0.95}},
            {sample: 11, steps: "....x.......x...", switches: ["Reverb"]},
            {sample: 31, steps: "............x...", knobs: {Level: 0.6}},
            {sample: 62, steps: "x.x..x..x.x..x..", knobs: {Level: 0.4, Pan: 0.3}},
            {sample: 21, steps: "..............xx", knobs: {Speed: 3}},
            {sample: 63, steps: "..x...x..x......", knobs: {Level: 0.5, Pan: -0.4}},
            {sample: 74, steps: "x.xx..x.x.xx..x.", knobs: {Level: 0.65, Decay: 0.45}},
            {sample: 112, steps: "x.....x.....x...", knobs: {Level: 0.5, Speed: 3}, switches: ["Reverb"]},
            {sample: 41, steps: "x.xxx.xxx.xxx.xx", knobs: {Level: 0.4}},
            {sample: 46, steps: "................"}
        ]
    },
    {
        name: "Deep House", swing: 0.12, reverbMix: 0.35, parts: [
            {sample: 1, steps: "x...x...x...x...", knobs: {Level: 0.9}},
            {sample: 31, steps: "....x.......x...", knobs: {Level: 0.55}, switches: ["Reverb"]},
            {sample: 61, steps: "...x......x..x..", knobs: {Level: 0.35, Pan: -0.4}, switches: ["Reverb"]},
            {sample: 65, steps: "..x..x........xx", knobs: {Level: 0.4, Pan: 0.4}},
            {sample: 66, steps: "x.xxx.xxx.xxx.xx", knobs: {Level: 0.3, Pan: 0.2}},
            {sample: 77, steps: "..x...x..x....x.", knobs: {Level: 0.8, Decay: 0.6}},
            {sample: 101, steps: "...x..x.......x.", knobs: {Level: 0.65}, switches: ["Reverb"]},
            {sample: 91, steps: "x...............", knobs: {Level: 0.35, HiCut: 0.7}, switches: ["Reverb"]},
            {sample: 43, steps: "x.x.x.x.x.x.x.x.", knobs: {Level: 0.3}},
            {sample: 47, steps: "..x...x...x...x.", knobs: {Level: 0.4}}
        ]
    },
    {
        name: "Downtempo", swing: 0.18, treble: -1, reverbMix: 0.4, parts: [
            {sample: 2, steps: "x......x..x.....", knobs: {Level: 0.9}},
            {sample: 11, steps: "....x.......x...", knobs: {Level: 0.45, HiCut: 0.7}, switches: ["Reverb"]},
            {sample: 133, steps: "..x..x....x..x.x", knobs: {Level: 0.45, Pan: -0.3}, switches: ["Reverb"]},
            {sample: 134, steps: "x.........x.....", knobs: {Level: 0.5}, switches: ["Reverb"]},
            {sample: 72, steps: "x.....x.........", knobs: {Level: 0.75}},
            {sample: 85, steps: "x..x......x.....", knobs: {Level: 0.55}, switches: ["Reverb"]},
            {sample: 92, steps: "x...............", knobs: {Level: 0.35}, switches: ["Reverb"]},
            {sample: 141, steps: "x...............", knobs: {Level: 0.35}},
            {sample: 44, steps: "..x.x...x.x...x.", knobs: {Level: 0.25, Pan: 0.3}},
            {sample: 66, steps: "................"}
        ]
    },
    {
        name: "Organic", swing: 0.1, reverbMix: 0.45, parts: [
            {sample: 5, steps: "x.....x.x.....x.", knobs: {Level: 0.75}},
            {sample: 68, steps: "...x..x.....x...", knobs: {Level: 0.35, Pan: 0.4}, switches: ["Reverb"]},
            {sample: 136, steps: "....x.....x...x.", knobs: {Level: 0.5, Pan: -0.2}, switches: ["Reverb"]},
            {sample: 135, steps: "x..x..x...x..x..", knobs: {Level: 0.5, Pan: 0.25}, switches: ["Reverb"]},
            {sample: 139, steps: "x.....x.....x...", knobs: {Level: 0.5}, switches: ["Reverb"]},
            {sample: 137, steps: "x...............", knobs: {Level: 0.4}},
            {sample: 131, steps: "........x.......", knobs: {Level: 0.35}, switches: ["Reverb"]},
            {sample: 97, steps: "x...............", knobs: {Level: 0.35}, switches: ["Reverb"]},
            {sample: 66, steps: "x.x.x.xxx.x.x.xx", knobs: {Level: 0.3}},
            {sample: 69, steps: "................"}
        ]
    },
    {
        name: "Klangreise", reverbMix: 0.6, parts: [
            {sample: 123, steps: "x...............", knobs: {Level: 0.6}, switches: ["Reverb"]},
            {sample: 121, steps: "......x.........", knobs: {Level: 0.5, Pan: -0.3}, switches: ["Reverb"]},
            {sample: 122, steps: "...........x....", knobs: {Level: 0.4, Pan: 0.3}, switches: ["Reverb"]},
            {sample: 127, steps: "..............x.", knobs: {Level: 0.25}, switches: ["Reverb"]},
            {sample: 147, steps: "x...............", knobs: {Level: 0.4}},
            {sample: 125, steps: "....x...........", knobs: {Level: 0.25, Speed: -5}, switches: ["Reverb"]},
            {sample: 99, steps: "x...............", knobs: {Level: 0.35}, switches: ["Reverb"]},
            {sample: 144, steps: "x...............", knobs: {Level: 0.35}},
            {sample: 126, steps: "........x.......", knobs: {Level: 0.3}, switches: ["Reverb"]},
            {sample: 149, steps: "................"}
        ]
    }
]
