
/**
 * Shape rhythm and space through volume and pan.
 * @group Audio Effects
 */
export interface TidalEffect extends AudioEffect {
    /** Always "Tidal" */
    readonly key: "Tidal"
    /** Waveform slope (-1.0 to 1.0, default -0.25) */
    slope: bipolar
    /** Waveform symmetry (0.0 to 1.0, default 0.5) */
    symmetry: unitValue
    /** Rate step index (0-16), the length of one cycle: 1/1, 1/2, 1/3, 1/4, 3/16, 1/6, 1/8, 3/32, 1/12, 1/16, 3/64, 1/24, 1/32, 1/48, 1/64, 1/96, 1/128 (default 3 = 1/4) */
    rate: int
    /** Depth (0.0 to 1.0, default 0.75) */
    depth: unitValue
    /** Phase offset in degrees (-180 to 180, default 0) */
    offset: float
    /** Phase offset between channels in degrees (-180 to 180, default 0; 180 = auto-pan) */
    channelOffset: float
}
