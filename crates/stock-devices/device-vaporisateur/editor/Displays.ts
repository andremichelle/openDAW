import {Func, int, TAU} from "@opendaw/lib-std"
import {BiquadCoeff, gainToDb} from "@opendaw/lib-dsp"
import type {AutomatableParameterFieldAdapter, PluginEditorContext} from "@opendaw/studio-adapters"

// Vaporisateur's displays: a waveform, the filter's response, the envelope with its playing voices
export namespace Displays {
    export const waveform = ({context, actualWidth, actualHeight, devicePixelRatio}: Painting,
                             theme: PluginEditorContext.Theme, fx: Func<number, number>): void => {
        const padding = devicePixelRatio * 2
        const top = padding
        const bottom = actualHeight - padding
        const valueToY = (value: number) => bottom + (top - bottom) * (0.5 * (value + 1.0))
        const centerY = valueToY(0.0)
        context.lineWidth = devicePixelRatio
        const path = new Path2D()
        path.moveTo(0, valueToY(fx(0)))
        for (let x = 1; x <= actualWidth; x++) {
            path.lineTo(x, valueToY(fx(x / actualWidth)))
        }
        context.strokeStyle = theme.display(0.75)
        context.stroke(path)
        path.lineTo(actualWidth, centerY)
        path.lineTo(0, centerY)
        const gradient = context.createLinearGradient(0, top, 0, bottom)
        gradient.addColorStop(0.0, theme.display(0.2))
        gradient.addColorStop(0.5, theme.display(0.0))
        gradient.addColorStop(1.0, theme.display(0.2))
        context.fillStyle = gradient
        context.fill(path)
        context.beginPath()
        context.moveTo(0, centerY)
        context.lineTo(actualWidth, centerY)
        context.strokeStyle = theme.display(0.25)
        context.stroke()
    }

    export type Painting = {
        readonly context: CanvasRenderingContext2D, readonly actualWidth: number, readonly actualHeight: number,
        readonly devicePixelRatio: number
    }

    export const paintingOf = ({context, width, height, devicePixelRatio}: PluginEditorContext.Canvas): Painting =>
        ({context, actualWidth: width, actualHeight: height, devicePixelRatio})

    export const filter = (theme: PluginEditorContext.Theme, cutoff: AutomatableParameterFieldAdapter<number>,
                           resonance: AutomatableParameterFieldAdapter<number>, order: AutomatableParameterFieldAdapter<number>) => {
        const coeff = new BiquadCoeff()
        const responses = {frequency: new Float32Array(0), magnitude: new Float32Array(0), phase: new Float32Array(0)}
        return ({context, actualWidth, actualHeight, devicePixelRatio}: Painting): void => {
            const oversampling = 4
            const invOversampling = 1.0 / oversampling
            const oversampledWidth = actualWidth * oversampling
            const padding = devicePixelRatio * 2
            const top = padding
            const bottom = actualHeight - padding
            const minDb = -24.0
            const maxDb = +24.0
            const o = order.getControlledValue()
            const gainToY = (value: number) => bottom + (top - bottom) * (gainToDb(value) * o - minDb) / (maxDb - minDb)
            const sf = 48000
            coeff.setLowpassParams(cutoff.getControlledValue() / sf, resonance.getControlledValue() / (o ** 1.25))
            if (responses.frequency.length !== oversampledWidth) {
                responses.frequency = new Float32Array(oversampledWidth)
                responses.magnitude = new Float32Array(oversampledWidth)
                responses.phase = new Float32Array(oversampledWidth)
            }
            for (let x = 0; x < oversampledWidth; x++) {
                responses.frequency[x] = cutoff.valueMapping.y(x / oversampledWidth) / sf
            }
            coeff.getFrequencyResponse(responses.frequency, responses.magnitude, responses.phase)
            const magResponse = responses.magnitude
            context.lineWidth = devicePixelRatio
            const path = new Path2D()
            path.moveTo(0, gainToY(magResponse[0]))
            for (let x = 1; x < oversampledWidth; x++) {
                const y = gainToY(magResponse[x])
                if (y >= bottom) {break}
                path.lineTo(x * invOversampling, y)
            }
            context.strokeStyle = theme.display(0.75)
            context.stroke(path)
            path.lineTo(actualWidth, bottom)
            path.lineTo(0, bottom)
            const gradient = context.createLinearGradient(0, top, 0, bottom)
            gradient.addColorStop(0.5, theme.display(0.2))
            gradient.addColorStop(1.0, theme.display(0.0))
            context.fillStyle = gradient
            context.fill(path)
            context.beginPath()
            context.setLineDash([2, 2])
            const zeroDbY = gainToY(1.0)
            context.moveTo(0, zeroDbY)
            context.lineTo(actualWidth, zeroDbY)
            context.strokeStyle = theme.display(0.25)
            context.stroke()
        }
    }

    export const envelope = (theme: PluginEditorContext.Theme, sustain: AutomatableParameterFieldAdapter<number>,
                             envValues: Float32Array) =>
        ({context, actualWidth, actualHeight, devicePixelRatio}: Painting): void => {
            const padding = devicePixelRatio * 2
            const top = padding
            const bottom = actualHeight - padding
            const valueToY = (value: number) => bottom + (top - bottom) * value
            const adsr = (x: number, s: number): number => {
                if (x < 0.25) {return x * 4.0}
                if (x < 0.5) {return 1.0 - (x - 0.25) * 4.0 * (1.0 - s)}
                if (x < 0.75) {return s}
                return s * (1.0 - (x - 0.75) * 4.0)
            }
            const s = sustain.getControlledValue()
            context.lineWidth = devicePixelRatio
            const path = new Path2D()
            path.moveTo(0, valueToY(adsr(0, s)))
            for (let x = 1; x <= actualWidth; x++) {
                path.lineTo(x, valueToY(adsr(x / actualWidth, s)))
            }
            context.strokeStyle = theme.display(0.75)
            context.stroke(path)
            path.lineTo(actualWidth, valueToY(0.0))
            path.lineTo(0, valueToY(0.0))
            const gradient = context.createLinearGradient(0, top, 0, bottom)
            gradient.addColorStop(0.0, theme.display(0.2))
            gradient.addColorStop(1.0, theme.display(0.0))
            context.fillStyle = gradient
            context.fill(path)
            context.beginPath()
            context.moveTo(actualWidth / 4, top)
            context.lineTo(actualWidth / 4, bottom)
            context.moveTo(actualWidth / 2, top)
            context.lineTo(actualWidth / 2, bottom)
            context.moveTo(actualWidth / 4 * 3, top)
            context.lineTo(actualWidth / 4 * 3, bottom)
            context.setLineDash([2, 2])
            context.strokeStyle = theme.display(0.2)
            context.stroke()
            for (let i = 0; i < envValues.length; i++) {
                const envValue = envValues[i]
                if (envValue === -1) {break}
                context.beginPath()
                context.arc(envValue * actualWidth, valueToY(adsr(envValue, s)), devicePixelRatio, 0.0, TAU)
                context.fillStyle = theme.displayFill()
                context.fill()
            }
        }

    export const smoothNoise = (x: number, frequency: number): number => {
        const p = x * frequency
        const i0 = Math.floor(p)
        const i1 = i0 + 1
        const t = p - i0
        const fade = t * t * (3.0 - 2.0 * t)
        const hash = (n: number): number => {
            const v = Math.sin(n * 127.1) * 43758.5453123
            return (v - Math.floor(v)) * 2.0 - 1.0
        }
        const n0 = hash(i0)
        const n1 = hash(i1)
        return n0 + (n1 - n0) * fade
    }

    // the classic waveforms by their index: sine, triangle, sawtooth, square
    export const waveformOf = (index: int): Func<number, number> => {
        switch (index) {
            case 0: return (x: number) => Math.sin(x * TAU)
            case 1: return (x: number) => 1.0 - 4.0 * Math.abs(x - 0.5)
            case 2: return (x: number) => 2.0 * x - 1.0
            default: return (x: number) => x < 0.5 ? 1.0 : -1.0
        }
    }
}
