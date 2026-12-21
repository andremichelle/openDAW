/**
 * One step of a Cubed pattern
 * @group Instrument Parts
 */
export interface CubedStep {
    /** MIDI note (0 to 127) */
    note: int
    /** Step plays */
    active: boolean
    /** Slide into the next step */
    slide: boolean
    /** Accent */
    accent: boolean
}

/**
 * One of the 16 Cubed patterns
 * @group Instrument Parts
 */
export interface CubedPattern {
    /** Number of steps played (1 to 64) */
    length: int
    /** 64 steps */
    readonly steps: ReadonlyArray<CubedStep>
    /** Replace the steps from the beginning and set the length */
    setSteps(steps: ReadonlyArray<Partial<CubedStep>>): void
}

/**
 * 303-style acid bassline synthesizer with a built-in sequencer
 * @group Instruments
 */
export interface Cubed extends Instrument {
    /** Always "Cubed" */
    readonly key: "Cubed"
    /** Tuning in cents (-1200 to 1200, default 0) */
    tuning: float
    /** Cutoff (0.0 to 1.0, default 0.0) */
    cutoff: unitValue
    /** Resonance (0.0 to 1.0, default 1.0) */
    resonance: unitValue
    /** Envelope modulation (0.0 to 1.0, default 1.0) */
    envMod: unitValue
    /** Decay (0.0 to 1.0, default 0.5) */
    decay: unitValue
    /** Accent (0.0 to 1.0, default 1.0) */
    accent: unitValue
    /** Volume in dB (default -12) */
    volume: float
    /** Waveform: 0 = saw, 1 = square */
    waveform: 0 | 1
    /** Active pattern (0 to 15) */
    patternIndex: int
    /** 16 patterns */
    readonly patterns: ReadonlyArray<CubedPattern>
    /** The groove its pattern plays through, null for none. Set a groove of the project or null. */
    groove: Nullable<AnyGroove>
}
