import {int} from "@opendaw/lib-std"

/** x is a hit, X an accented one, `notes` are semitones above the lowest key */
export type WummsExample = {
    readonly name: string
    readonly steps: string
    readonly notes?: ReadonlyArray<int>
    readonly slides?: string
    readonly reversed?: string
    readonly knobs: Readonly<Record<string, number>>
}

export const WummsExamples: ReadonlyArray<WummsExample> = [
    {
        name: "Four to the Floor", steps: "X...x...X...x...",
        knobs: {pitch: 10, bend: 0.5, time: 0.24, pulseColour: 0.6, pulseLevel: 0.5, attack: 0, decay: 0.5, drive: 0.25, tone: 0.85}
    },
    {
        name: "Long Boom", steps: "X......x..x.....",
        knobs: {pitch: 8, bend: 0.4, time: 0.08, pulseColour: 0.4, pulseLevel: 0.3, attack: 0, decay: 0.85, drive: 0.1, tone: 0.7}
    },
    {
        name: "Bass Line", steps: "X.xx.xX.x.xx.xxx", slides: "..x..x....x..x..",
        notes: [0, 0, 0, 12, 0, 3, 5, 0, 0, 0, 7, 5, 0, 3, 0, 10],
        knobs: {pitch: 12, bend: 0.12, time: 0.05, pulseColour: 0.5, pulseLevel: 0.2, attack: 0.05, decay: 0.45, drive: 0.35, tone: 0.55}
    },
    {
        name: "Broken Beat", steps: "X..x..x...X..x..", reversed: "......x......x..",
        knobs: {pitch: 11, bend: 0.55, time: 0.22, pulseColour: 0.7, pulseLevel: 0.6, attack: 0, decay: 0.42, drive: 0.4, tone: 0.8}
    },
    {
        name: "Hard Kick", steps: "X...X...X...X.xx",
        knobs: {pitch: 13, bend: 0.6, time: 0.3, pulseColour: 0.75, pulseLevel: 0.7, attack: 0, decay: 0.6, drive: 0.95, tone: 0.9}
    }
]
