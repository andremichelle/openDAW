const height = 157
const padding = 10
const min = 0
const range = 27
const rangeInv = 1.0 / range

// the compressor's decibel scale (0 to 27 dB) over the display height, as the studio's LinearScale computes it
export const Vertical = {
    scale: {
        normToUnit: (norm: number): number => min + norm * range,
        unitToNorm: (unit: number): number => (unit - min) * rangeInv
    },
    height,
    padding,
    innerHeight: height - padding * 2
}
