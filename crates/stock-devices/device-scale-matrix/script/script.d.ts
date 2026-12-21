/**
 * Moves every note onto the nearest key of a scale (ties go down), or through a custom grid
 * @group MIDI Effects
 */
export interface ScaleMatrixEffect extends MIDIEffect {
    /** Always "ScaleMatrix" */
    readonly key: "ScaleMatrix"
    /** Root pitch class (0 to 11, 0 = C, default 0) */
    root: int
    /**
     * Scale (0 to 15, default 0): Major, Natural Minor, Harmonic Minor, Melodic Minor, Dorian, Phrygian, Lydian,
     * Mixolydian, Locrian, Pentatonic Major, Pentatonic Minor, Blues, Whole Tone, Diminished, Augmented, 15 Custom
     */
    scale: int
    /** Uses the key of the project's key track at the note's position instead of root and scale (default false) */
    follow: boolean
    /** The custom grid, used when scale is 15: per note above the root its offset in semitones (-6 to 11), 12 mutes it */
    readonly custom: ReadonlyArray<int>
    /** Replace the custom grid, up to 12 offsets starting at the root */
    setCustom(offsets: ReadonlyArray<int>): void
}
