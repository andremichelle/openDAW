import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"

const TAU = Math.PI * 2

// The engine's phase maps at FULL DCW (pd.rs), drawn as one cycle of cos(2π·m(x)).
const phaseMap = (wave: number, x: number): number => {
    switch (wave) {
        case 0: {
            const d = 0.022
            return x < d ? 0.5 * x / d : 0.5 + 0.5 * (x - d) / (1.0 - d)
        }
        case 1: {
            const d = 0.03
            if (x < d) {return 0.5 * x / d}
            if (x < 0.5) {return 0.5}
            if (x < 0.5 + d) {return 0.5 + 0.5 * (x - 0.5) / d}
            return 1.0
        }
        case 2: {
            const d = 0.048
            return x < d ? x / d : 1.0
        }
        case 3: {
            const a = 0.975
            return x < a ? x / a : 1.0 + (x - a) / (1.0 - a)
        }
        case 4: {
            const d = 0.022
            if (x < 0.5) {return x}
            if (x < 0.5 + d) {return 0.5 + 0.5 * (x - 0.5) / d}
            return 1.0
        }
        default:
            return x
    }
}

const sample = (wave: number, x: number): number => {
    if (wave < 5) {return Math.cos(TAU * phaseMap(wave, x))}
    const window = wave === 5 ? 1.0 - x : wave === 6 ? 1.0 - Math.abs(2.0 * x - 1.0) : Math.min(2.0 * (1.0 - x), 1.0)
    const k = 6.0
    return window * (Math.cos(TAU * ((x * k) % 1.0)) - 1.0) + 1.0
}

// A one-cycle glyph of the selected CZ waveform (full-DCW shape), the wave cells' icon; wave 2 shows index 0 as off
export const WaveDisplay = (context: PluginEditorContext, parameter: PluginEditorContext.Parameter<number>,
                            offValue: boolean): HTMLCanvasElement => {
    const {lifecycle, theme} = context
    const factory = DefaultFactory.of(context)
    const display = factory.canvas(({context, width: actualWidth, height: actualHeight, devicePixelRatio}) => {
        const value = parameter.getControlledValue()
        const wave = offValue ? value - 1 : value
        context.clearRect(0, 0, actualWidth, actualHeight)
        context.lineWidth = devicePixelRatio
        const padding = devicePixelRatio * 2
        const top = padding
        const bottom = actualHeight - padding
        const middle = actualHeight * 0.5
        const amplitude = middle - padding
        const path = new Path2D()
        if (wave < 0) {
            context.setLineDash([devicePixelRatio * 3, devicePixelRatio * 3])
            path.moveTo(0, middle)
            path.lineTo(actualWidth, middle)
        } else {
            for (let x = 0; x <= actualWidth; x++) {
                const y = middle - sample(wave, x / actualWidth) * amplitude
                if (x === 0) {path.moveTo(x, y)} else {path.lineTo(x, y)}
            }
        }
        context.strokeStyle = theme.display(wave < 0 ? 0.35 : 0.75)
        context.stroke(path)
        context.setLineDash([])
        path.lineTo(actualWidth, middle)
        path.lineTo(0, middle)
        const gradient = context.createLinearGradient(0, top, 0, bottom)
        gradient.addColorStop(0.0, theme.display(0.2))
        gradient.addColorStop(0.5, theme.display(0.0))
        gradient.addColorStop(1.0, theme.display(0.2))
        context.fillStyle = gradient
        context.fill(path)
        context.beginPath()
        context.moveTo(0, middle)
        context.lineTo(actualWidth, middle)
        context.strokeStyle = theme.display(0.25)
        context.stroke()
    })
    lifecycle.own(parameter.subscribe(() => display.update()))
    display.element.classList.add("wave-display")
    return display.element
}
