import {int, unitValue} from "@opendaw/lib-std"

/** what the filters let through */
export namespace BernsteinResponse {
    type Complex = readonly [real: number, imaginary: number]

    const multiply = ([a, b]: Complex, [c, d]: Complex): Complex => [a * c - b * d, a * d + b * c]
    const divide = (a: Complex, [c, d]: Complex): Complex => {
        const size = c * c + d * d
        return multiply(a, [c / size, -d / size])
    }
    const mix = (a: Complex, b: Complex, amount: number): Complex => [a[0] + (b[0] - a[0]) * amount, a[1] + (b[1] - a[1]) * amount]

    /** the gain of the filter at `ratio` of its cutoff, as the device computes it for quiet sound */
    export const gain = (model: int, ratio: number, resonance: unitValue, character: unitValue): number => {
        const pole = divide([1, 0], [1, ratio])
        if (model < 2) {
            const [second, amount] = [multiply(pole, pole), Math.min(resonance * (model === 0 ? 4.3 : 4.15), 3.92)]
            const fourth = multiply(second, second)
            const tap = character < 0.5 ? mix(fourth, second, character * 2) : mix(second, pole, character * 2 - 1)
            return Math.hypot(...divide(tap, [1 + amount * fourth[0], amount * fourth[1]])) * (1 + amount * (model === 0 ? 0.2 : 0.6))
        }
        const damping = Math.max(2 - resonance * (model === 2 ? 2.2 : 1.86), 0.06)
        const square = ratio * ratio
        const [low, high] = model === 2 ? [1 - character, character] : [Math.min(2 - character * 2, 1), Math.min(character * 2, 1)]
        return Math.abs(low - high * square) / Math.hypot(1 - square, damping * ratio)
    }
}
