/**
 * Vaporisateur oscillator
 * @group Instrument Parts
 */
export interface VaporisateurOscillator {
    /** Waveform */
    waveform: ClassicWaveform
    /** Volume in dB (osc 1 default -6, osc 2 default -inf) */
    volume: float
    /** Octave offset (-3 to 3, default 0) */
    octave: int
    /** Fine-tuning in cents (-1200 to 1200, default 0) */
    tune: float
}

/**
 * Vaporisateur LFO
 * @group Instrument Parts
 */
export interface VaporisateurLFO {
    /** Waveform */
    waveform: ClassicWaveform
    /** Rate in Hz (0.0001 to 30, default 1.0) */
    rate: float
    /** Sync the rate to the tempo (default false) */
    sync: boolean
    /** Modulation amount to pitch (-1.0 to 1.0, default 0.0) */
    targetTune: bipolar
    /** Modulation amount to filter cutoff (-1.0 to 1.0, default 0.0) */
    targetCutoff: bipolar
    /** Modulation amount to volume (-1.0 to 1.0, default 0.0) */
    targetVolume: bipolar
}

/**
 * Vaporisateur noise generator
 * @group Instrument Parts
 */
export interface VaporisateurNoise {
    /** Attack in seconds (0.001 to 5.0) */
    attack: float
    /** Hold in seconds (0.001 to 5.0) */
    hold: float
    /** Release in seconds (0.001 to 5.0) */
    release: float
    /** Volume in dB (default -inf) */
    volume: float
}

/**
 * Classic subtractive synthesizer
 * @group Instruments
 */
export interface Vaporisateur extends Instrument {
    /** Always "Vaporisateur" */
    readonly key: "Vaporisateur"
    /** Filter cutoff in Hz (20 to 20000, default 8000) */
    cutoff: float
    /** Filter resonance (0.01 to 10, default 0.1) */
    resonance: float
    /** Filter order (1 to 4 poles, default 1) */
    filterOrder: 1 | 2 | 3 | 4
    /** Filter envelope amount (-1.0 to 1.0, default 0.0) */
    filterEnvelope: bipolar
    /** Filter keyboard tracking (-1.0 to 1.0, default 0.0) */
    filterKeyboard: bipolar
    /** Envelope attack in seconds (0.001 to 5.0, default 0.005) */
    attack: float
    /** Envelope decay in seconds (0.001 to 5.0, default 0.1) */
    decay: float
    /** Envelope sustain level (0.0 to 1.0, default 0.5) */
    sustain: unitValue
    /** Envelope release in seconds (0.001 to 5.0, default 0.5) */
    release: float
    /** Monophonic or polyphonic */
    voicingMode: VoicingMode
    /** Glide time (0.0 to 1.0, default 0.0) */
    glideTime: unitValue
    /** Unison voices (1, 3 or 5, default 1) */
    unisonCount: 1 | 3 | 5
    /** Unison detune in cents (1 to 1200, default 30) */
    unisonDetune: float
    /** Unison stereo spread (0.0 to 1.0, default 1.0) */
    unisonStereo: unitValue
    /** The LFO */
    readonly lfo: VaporisateurLFO
    /** Two oscillators */
    readonly oscillators: ReadonlyArray<VaporisateurOscillator>
    /** The noise generator */
    readonly noise: VaporisateurNoise
}
