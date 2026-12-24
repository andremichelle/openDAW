import {int} from "@opendaw/lib-std"

/** notes are semitones above A0, -1 is a rest; `slides` marks the steps that slide into the next */
export type KnarzExample = {
    readonly name: string
    readonly group: 0 | 1 | 2
    readonly lanes: ReadonlyArray<{ readonly notes: ReadonlyArray<int>, readonly slides?: string }>
    readonly knobs: Readonly<Record<string, number>>
    readonly switches: ReadonlyArray<"lfoAmp" | "lfoPitch" | "lfoCutoff" | "sustain" | "ampEg">
}

const knobs = (values: Readonly<Record<string, number>>): Readonly<Record<string, number>> => ({
    peak: 0.35, cutoff: 0.4, attack: 0, decay: 0.45, egInt: 0.35, lfoRate: 0.45, lfoInt: 0, lfoWave: 0,
    pitch1: 0, pitch2: 0.1, pitch3: -12, wave1: 0, wave2: 0, wave3: 0, ...values
})

export const KnarzExamples: ReadonlyArray<KnarzExample> = [
    {
        name: "Rolling Bass", group: 2, switches: ["ampEg"], knobs: knobs({decay: 0.38, cutoff: 0.32}),
        lanes: [{notes: [12, -1, 12, 12, -1, 12, 24, -1, 12, -1, 12, 12, -1, 15, 12, 10], slides: ".....x.......x.."}]
    },
    {
        name: "Squelch", group: 2, switches: ["ampEg"], knobs: knobs({peak: 0.75, cutoff: 0.3, egInt: 0.5, decay: 0.42, pitch2: 0, pitch3: 0}),
        lanes: [{notes: [12, 12, 24, -1, 12, 15, -1, 12, 24, -1, 12, 22, 12, -1, 19, 17], slides: ".x...x.....x..x."}]
    },
    {
        name: "Wobble", group: 2, switches: ["lfoCutoff", "sustain", "ampEg"],
        knobs: knobs({peak: 0.45, cutoff: 0.4, egInt: 0, lfoRate: 0.64, lfoInt: 0.6, wave1: 1, wave2: 1}),
        lanes: [{notes: [12, 12, 12, 12, 12, 12, 12, 12, 15, 15, 15, 15, 10, 10, 10, 10], slides: "xxxxxxx.xxx.xxx."}]
    },
    {
        name: "Minor Chords", group: 0, switches: ["ampEg"], knobs: knobs({pitch2: 0, pitch3: 0, cutoff: 0.5, decay: 0.55}),
        lanes: [
            {notes: [24, -1, -1, 24, -1, -1, 24, -1, 22, -1, -1, 22, -1, -1, 22, -1]},
            {notes: [27, -1, -1, 27, -1, -1, 27, -1, 26, -1, -1, 26, -1, -1, 26, -1]},
            {notes: [31, -1, -1, 31, -1, -1, 31, -1, 29, -1, -1, 29, -1, -1, 29, -1]}
        ]
    },
    {
        name: "Bass and Lead", group: 1, switches: ["ampEg"], knobs: knobs({pitch2: -12, pitch3: 0, wave3: 1, cutoff: 0.45}),
        lanes: [
            {notes: [12, -1, -1, 12, -1, -1, 12, -1, 8, -1, -1, 8, -1, -1, 10, -1]}, {notes: []},
            {notes: [36, -1, 39, -1, 43, -1, 39, -1, 36, -1, 39, -1, 44, 43, 39, -1], slides: "............x..."}
        ]
    }
]
