/** what a mood sets, all in their order */
export type KlangkreisMood = {
    readonly name: string
    readonly sings: ReadonlyArray<number>
    /** in semitones */
    readonly tunes: ReadonlyArray<number>
    readonly knobs: Readonly<Record<string, number>>
}

export const KlangkreisMoods: ReadonlyArray<KlangkreisMood> = [
    {
        name: "Stiller See",
        sings: [0.6, 0.4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], tunes: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        knobs: {pitch: 0, beating: 0.25, decay: 0.6, mallet: 0.3, swell: 0.6, breath: 0.55, breathTime: 20, waves: 0.3, reverb: 0.5}
    },
    {
        name: "Morgennebel",
        sings: [0.45, 0.4, 0.35, 0, 0.3, 0, 0, 0, 0, 0, 0, 0, 0, 0], tunes: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        knobs: {pitch: 0, beating: 0.3, decay: 0.6, mallet: 0.2, swell: 0.75, breath: 0.8, breathTime: 26, waves: 0.4, reverb: 0.6}
    },
    {
        name: "Mondnacht",
        sings: [0.55, 0.45, 0, 0.35, 0, 0.25, 0, 0, 0, 0, 0, 0, 0, 0], tunes: [-3, -3, -5, -3, 0, -2, 4, 2, -3, -3, 0, 0, 0, -3],
        knobs: {pitch: 0, beating: 0.35, decay: 0.65, mallet: 0.3, swell: 0.65, breath: 0.75, breathTime: 22, waves: 0.35, reverb: 0.55}
    },
    {
        name: "Tiefer Gong",
        sings: [0.5, 0, 0, 0, 0, 0, 0.75, 0, 0, 0, 0, 0, 0, 0], tunes: [-5, 0, 0, 0, 0, 0, -5, 0, -5, 0, 0, 0, 0, 0],
        knobs: {pitch: 0, beating: 0.4, decay: 0.8, mallet: 0.25, swell: 0.8, breath: 0.65, breathTime: 32, waves: 0.3, reverb: 0.6}
    },
    {
        name: "Sternenstaub",
        sings: [0.3, 0, 0.35, 0.3, 0.35, 0.3, 0, 0.3, 0, 0, 0, 0, 0, 0], tunes: [0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        knobs: {pitch: 0, beating: 0.2, decay: 0.55, mallet: 0.45, swell: 0.6, breath: 1, breathTime: 14, waves: 0.6, reverb: 0.7}
    },
    {
        name: "Alles schwingt",
        sings: [0.6, 0.5, 0.4, 0.35, 0.35, 0.3, 0.5, 0.2, 0.4, 0.4, 0, 0.3, 0.2, 0], tunes: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        knobs: {pitch: -2, beating: 0.3, decay: 0.7, mallet: 0.3, swell: 0.7, breath: 0.9, breathTime: 30, waves: 0.3, reverb: 0.5}
    },
    {
        name: "Klangreise",
        sings: [0.45, 0, 0, 0, 0, 0, 0.45, 0, 0.6, 0.4, 0, 0, 0.25, 0], tunes: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        knobs: {pitch: 0, beating: 0.25, decay: 0.65, mallet: 0.3, swell: 0.7, breath: 0.7, breathTime: 26, waves: 0.3, reverb: 0.55}
    },
    {
        name: "Regenwald",
        sings: [0.4, 0.3, 0, 0, 0, 0, 0, 0, 0, 0.35, 0.45, 0, 0.3, 0], tunes: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        knobs: {pitch: 0, beating: 0.25, decay: 0.6, mallet: 0.3, swell: 0.6, breath: 0.7, breathTime: 20, waves: 0.3, reverb: 0.5}
    },
    {
        name: "Meeresatem",
        sings: [0, 0.35, 0, 0, 0, 0, 0, 0, 0.45, 0.45, 0, 0.5, 0, 0], tunes: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        knobs: {pitch: 0, beating: 0.2, decay: 0.65, mallet: 0.25, swell: 0.7, breath: 0.85, breathTime: 18, waves: 0.3, reverb: 0.5}
    },
    {
        name: "Trommelreise",
        sings: [0.35, 0, 0, 0, 0, 0, 0, 0, 0.55, 0, 0.2, 0, 0, 0.55], tunes: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        knobs: {pitch: 0, beating: 0.3, decay: 0.5, mallet: 0.2, swell: 0.6, breath: 0.45, breathTime: 32, waves: 0.2, reverb: 0.4}
    }
]
