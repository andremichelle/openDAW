import {int} from "@opendaw/lib-std"

/** a line of sixteen for each voice it uses: x strikes, X accents, r rubs, R rubs with a strike */
export type KlangkreisExample = {
    readonly name: string
    /** 0 = 1/16, 1 = 1/8, 2 = 1/4, 3 = 1/2 */
    readonly pace: int
    readonly lines: Readonly<Partial<Record<string, string>>>
    /** semitones for each of the eight */
    readonly tunes?: ReadonlyArray<int>
    readonly knobs: Readonly<Record<string, number>>
}

export const KlangkreisExamples: ReadonlyArray<KlangkreisExample> = [
    {
        name: "Ankommen", pace: 2,
        lines: {
            "Groß": "X.......x.......", "Mittel": "....x.......x...", "Klein 1": "......x.........", "Klein 3": "..............x.",
            "Gong": "x...............", "Zimbeln": "X..............."
        },
        knobs: {pitch: 0, beating: 0.35, decay: 0.7, mallet: 0.3, reverb: 0.45, human: 0.35}
    },
    {
        name: "Singende Schalen", pace: 2,
        lines: {
            "Groß": "Rrrrrrrr........", "Mittel": "........Rrrrrrrr", "Klein 2": "....x.......x...", "Klein 4": "..........x....."
        },
        knobs: {pitch: 0, beating: 0.3, decay: 0.6, mallet: 0.2, reverb: 0.5, human: 0.3}
    },
    {
        name: "Regen", pace: 1,
        lines: {
            "Groß": "x...............", "Klein 1": "x..x......x.....", "Klein 2": "..x...x......x..", "Klein 3": "....x...x......x",
            "Klein 4": ".....x.....x....", "Zimbeln": "............x..."
        },
        knobs: {pitch: 0, beating: 0.25, decay: 0.45, mallet: 0.55, reverb: 0.5, human: 0.6}
    },
    {
        name: "Mondnacht", pace: 1,
        lines: {
            "Groß": "X.......x.......", "Mittel": "..x...x...x...x.", "Klein 1": "...x.......x....", "Klein 2": "....x.......x...",
            "Klein 3": ".......x........", "Klein 4": "...............x", "Gong": "X..............."
        },
        tunes: [-3, -3, -5, -3, 0, -2, 4, 4],
        knobs: {pitch: 0, beating: 0.4, decay: 0.5, mallet: 0.4, reverb: 0.4, human: 0.25}
    },
    {
        name: "Gongbad", pace: 3,
        lines: {
            "Gong": "X...x...X...rrrr", "Groß": "..rrrr......x...", "Zimbeln": "...............x"
        },
        knobs: {pitch: -2, beating: 0.5, decay: 0.85, mallet: 0.25, reverb: 0.55, human: 0.3}
    },
    {
        name: "Downtempo", pace: 0,
        lines: {
            "Groß": "X.........x.....", "Mittel": "......x.......x.", "Klein 1": "...x..x..x..x...", "Klein 3": "..........x....x",
            "Klein 4": ".......x........", "Zimbeln": "....x.......x..."
        },
        knobs: {pitch: 0, beating: 0.2, decay: 0.1, mallet: 0.6, reverb: 0.25, human: 0.15}
    }
]
