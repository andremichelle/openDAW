/**
 * Neon vibrato
 * @group Instrument Parts
 */
export interface NeonVibrato {
    /** Waveform: 0 = Triangle, 1 = Saw Up, 2 = Saw Down, 3 = Square */
    wave: 0 | 1 | 2 | 3
    /** Delay (0 to 99) */
    delay: float
    /** Rate (0 to 99) */
    rate: float
    /** Depth (0 to 99) */
    depth: float
}

/**
 * One of the two Neon oscillator lines
 * @group Instrument Parts
 */
export interface NeonLine {
    /** First waveform (0-7): Saw, Square, Pulse, Double Sine, Saw-Pulse, Resonance Saw, Resonance Triangle, Resonance Trapezoid */
    wave1: int
    /** Second waveform (0 = off, 1-8 = the waves above) */
    wave2: int
    /** DCW key follow (0 to 9) */
    dcwKeyFollow: float
    /** DCA key follow (0 to 9) */
    dcaKeyFollow: float
}

/**
 * One 8-stage Neon envelope (rates and levels in the CZ 0-99 domain)
 * @group Instrument Parts
 */
export interface NeonEnvelope {
    /** Rate of stage 1 (0 to 99) */
    rate1: float
    /** Rate of stage 2 (0 to 99) */
    rate2: float
    /** Rate of stage 3 (0 to 99) */
    rate3: float
    /** Rate of stage 4 (0 to 99) */
    rate4: float
    /** Rate of stage 5 (0 to 99) */
    rate5: float
    /** Rate of stage 6 (0 to 99) */
    rate6: float
    /** Rate of stage 7 (0 to 99) */
    rate7: float
    /** Rate of stage 8 (0 to 99) */
    rate8: float
    /** Level of stage 1 (0 to 99) */
    level1: float
    /** Level of stage 2 (0 to 99) */
    level2: float
    /** Level of stage 3 (0 to 99) */
    level3: float
    /** Level of stage 4 (0 to 99) */
    level4: float
    /** Level of stage 5 (0 to 99) */
    level5: float
    /** Level of stage 6 (0 to 99) */
    level6: float
    /** Level of stage 7 (0 to 99) */
    level7: float
    /** Level of stage 8 (0 to 99) */
    level8: float
    /** Sustain stage (1 to 8, 0 = none) */
    sustain: int
    /** End stage (1 to 8) */
    end: int
}

/**
 * CZ-style phase distortion synthesizer
 * @group Instruments
 */
export interface Neon extends Instrument {
    /** Always "Neon" */
    readonly key: "Neon"
    /** Line select (0-3): 1, 2, 1+1', 1+2' */
    lineSelect: 0 | 1 | 2 | 3
    /** Modulation (0-2): Off, Ring, Noise */
    modulation: 0 | 1 | 2
    /** Octave (-3 to 3) */
    octave: int
    /** Detune of the primed line in cents (-4800 to 4800) */
    detune: float
    /** Glide time (0.0 to 1.0) */
    glideTime: unitValue
    /** Master tune in cents (-1200 to 1200) */
    tune: float
    /** Monophonic or polyphonic */
    voicingMode: VoicingMode
    /** The vibrato */
    readonly vibrato: NeonVibrato
    /** Two lines */
    readonly lines: ReadonlyArray<NeonLine>
    /** Six envelopes in fixed order: line1 pitch, line1 DCW, line1 DCA, line2 pitch, line2 DCW, line2 DCA */
    readonly envelopes: ReadonlyArray<NeonEnvelope>
}
