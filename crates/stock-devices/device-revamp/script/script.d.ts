/**
 * High/low-pass band of the Revamp equalizer
 * @group Effect Parts
 */
export interface RevampPass {
    /** Enable the band */
    enabled: boolean
    /** Frequency in Hz (20 to 20000) */
    frequency: float
    /** Filter order (0 to 3 = 6, 12, 18, 24 dB/oct) */
    order: 0 | 1 | 2 | 3
    /** Resonance (0.01 to 10) */
    q: float
}

/**
 * Shelf band of the Revamp equalizer
 * @group Effect Parts
 */
export interface RevampShelf {
    /** Enable the band */
    enabled: boolean
    /** Frequency in Hz (20 to 20000) */
    frequency: float
    /** Gain in dB (-24 to 24) */
    gain: float
}

/**
 * Bell band of the Revamp equalizer
 * @group Effect Parts
 */
export interface RevampBell {
    /** Enable the band */
    enabled: boolean
    /** Frequency in Hz (20 to 20000) */
    frequency: float
    /** Gain in dB (-24 to 24) */
    gain: float
    /** Resonance (0.01 to 10) */
    q: float
}

/**
 * Graphical equalizer with seven bands
 * @group Audio Effects
 */
export interface RevampEffect extends AudioEffect {
    /** Always "Revamp" */
    readonly key: "Revamp"
    /** High-pass band */
    readonly highPass: RevampPass
    /** Low shelf band */
    readonly lowShelf: RevampShelf
    /** Low bell band */
    readonly lowBell: RevampBell
    /** Mid bell band */
    readonly midBell: RevampBell
    /** High bell band */
    readonly highBell: RevampBell
    /** High shelf band */
    readonly highShelf: RevampShelf
    /** Low-pass band */
    readonly lowPass: RevampPass
}
