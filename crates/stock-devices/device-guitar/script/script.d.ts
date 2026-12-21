/**
 * What a Guitar step plays: strums cross the step's strings (down from the low E, up from the high e), "mute" is
 * a palm muted down strum, "chuck" a muted percussive hit, "bass" and "alternate" the lowest and second lowest
 * sounding string, "pick" plucks the step's strings together, "stop" silences the strings, "chop" strums the
 * step's strings and damps them right away, "rest" plays nothing
 * @group Instrument Parts
 */
export type GuitarStroke = "rest" | "down" | "up" | "mute" | "chuck" | "bass" | "alternate" | "pick" | "stop" | "chop"

/**
 * One step of the Guitar pattern
 * @group Instrument Parts
 */
export interface GuitarStep {
    /** What the step plays. Like the editor, a new pick starts without strings and a strum after a stroke that ignored them takes all six */
    stroke: GuitarStroke
    /** The strings the stroke plays as a mask, bit 0 is the low E, bit 5 the high e (0 to 63, default 63). A strum crosses them, a pick plucks them together */
    strings: int
    /** Velocity in percent, the velocity variation scales all strings of the step alike (0 to 100, default 80) */
    velocity: int
    /** How long the stroke takes to cross the strings in percent, higher is slower, 50 strums at the device Speed (0 to 100, default 50) */
    speed: int
    /** How far each string bends up and back within the step, low E first: 0 = none, 1 = ¼, 2 = ½, 3 = 1, 4 = 2 semitones (default all 0) */
    bends: ReadonlyArray<int>
}

/**
 * One of the 16 Guitar pattern slots
 * @group Instrument Parts
 */
export interface GuitarSlot {
    /** Number of steps played (1 to 64, default 16) */
    length: int
    /** 64 steps */
    readonly steps: ReadonlyArray<GuitarStep>
    /** Set the given fields of the steps from the beginning and set the length. Fields left out keep their value, except that a stroke of another kind resets strings and bends like the editor */
    setSteps(steps: ReadonlyArray<Partial<GuitarStep>>): void
    /** Load a built in pattern by name into this slot, see {@link Guitar.patternNames} */
    load(name: string): void
}

/**
 * Six string Karplus-Strong guitar. In mode 0 the pattern of the playing slot strums a chord while the transport
 * runs: the chord of the chord track, or one of 16 custom shapes chosen with `chord`. A custom shape plays its exact
 * frets, ignores the chord track and is heard by no other device. Automate `chord` and `slot` to play an own
 * progression and change the rhythm. Played notes sound on the strings in both modes.
 * @example
 * ```ts
 * const guitar = project.addInstrumentUnit("Guitar").instrument
 * guitar.setShape(0, [-1, 3, 2, 0, 1, 0])
 * guitar.setShape(1, [12, 0, 0, 0, 12, 0])
 * guitar.chord = 1
 * guitar.patterns[3].load("Travis")
 * guitar.patterns[4].setSteps([{stroke: "bass"}, {stroke: "rest"}, {stroke: "pick", strings: 0b110000}, {stroke: "rest"}])
 * guitar.slot = 4
 * ```
 * @group Instruments
 */
export interface Guitar extends Instrument {
    /** Always "Guitar" */
    readonly key: "Guitar"
    /** 0 = strum the chord track with the pattern, 1 = play notes only (default 0) */
    mode: 0 | 1
    /** Pattern speed: 0 = eighths, 1 = sixteenths, 2 = thirty-seconds (default 1) */
    rate: 0 | 1 | 2
    /** How long a strum takes to cross the strings, higher is slower (0.0 to 1.0, default 0.3) */
    speed: unitValue
    /** Strum timing variation (0.0 to 1.0, default 0.2) */
    speedVariation: unitValue
    /** Velocity (0.0 to 1.0, default 0.8) */
    velocity: unitValue
    /** Velocity variation per stroke, the same for all its strings (0.0 to 1.0, default 0.75) */
    velocityVariation: unitValue
    /** Strum level across the strings: above 0 the treble strings are louder, below 0 the bass strings (-1.0 to 1.0, default 0.0) */
    tilt: bipolar
    /** Neck position: 0 = Open, 1 = 3rd, 2 = 5th, 3 = 7th, 4 = 9th, 5 = 12th fret (default 0) */
    position: int
    /** Tuning: 0 = Standard, 1 = Drop D, 2 = Open G, 3 = DADGAD, 4 = Bass, 5 = Custom, which plays {@link Guitar.notes} (default 0) */
    tuning: int
    /** Body: 0 = Off, 1 = Dreadnought, 2 = Classical, 3 = Parlor, 4 = Jumbo, 5 = Archtop, 6 = Electric Neck, 7 = Electric Bridge, 8 = Acoustic Bass, 9 = Electric Bass (default 1) */
    body: int
    /** String damping, higher rings shorter and darker (0.0 to 1.0, default 0.33) */
    damping: unitValue
    /** Damping variation per pluck (0.0 to 1.0, default 0.5) */
    dampingVariation: unitValue
    /** Pick brightness (0.0 to 1.0, default 0.5) */
    pluck: unitValue
    /** Pick brightness variation per pluck (0.0 to 1.0, default 0.5) */
    pluckVariation: unitValue
    /** Shortens the ringing strings up to two octaves higher, every pick still sounds like the full string (0.0 to 1.0, default 0.0) */
    tension: unitValue
    /** Where the pick hits the string, from the bridge to the middle (0.0 to 1.0, default 0.2) */
    spot: unitValue
    /** What plucks the strings: 0 = Finger, 1 = Thumb, 2 = Nail, 3 = Plectrum (default 3) */
    pick: int
    /** Stereo spread of the strings (0.0 to 1.0, default 0.6) */
    spread: unitValue
    /** Volume in dB (default -6) */
    volume: float
    /** The slot that plays (0 to 15, default 0), a change takes over at once */
    slot: int
    /** 0 strums the chord track, 1 to 16 the custom shape of that number (default 0). An empty shape strums the chord track */
    chord: int
    /** The 16 custom shapes, each six frets from the low E: -1 mutes a string, 0 is open, up to 24 */
    readonly shapes: ReadonlyArray<ReadonlyArray<int>>
    /** Sets a custom shape (0 to 15) from six frets, low E first: -1 mutes a string, 0 is open, up to 24, out of range frets are clamped */
    setShape(index: int, frets: ReadonlyArray<int>): void
    /** The six open notes of the Custom tuning, low string first: a MIDI note from 24 to 88 or -1 for a string that is off. All off plays Standard */
    readonly notes: ReadonlyArray<int>
    /** Sets the six open notes of the Custom tuning, low string first: a MIDI note from 24 to 88 or -1 for a string that is off, out of range notes are clamped */
    setNotes(notes: ReadonlyArray<int>): void
    /** The groove the pattern plays through, null for none. Set a groove of the project or null. */
    groove: Nullable<AnyGroove>
    /** The 16 pattern slots, a new Guitar fills them with built in patterns */
    readonly patterns: ReadonlyArray<GuitarSlot>
    /** The names of the built in patterns */
    readonly patternNames: ReadonlyArray<string>
}
