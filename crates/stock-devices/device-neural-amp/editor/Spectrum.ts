import {int, isNull, linear, Nullable} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"

const MinFrequency = 20
const MaxFrequency = 20000
const MinDecibel = -60
const MaxDecibel = -3

const LogDb = Math.log(10.0) / 20.0
const gainToDb = (gain: number): number => Math.log(gain) / LogDb

// The amp's output spectrum (live stream key 0xFFF) on 20 Hz to 20 kHz and -60 to -3 dB, filled below the curve
export namespace Spectrum {
    export const create = (context: PluginEditorContext): HTMLCanvasElement => {
        const {lifecycle, project, theme} = context
        const factory = DefaultFactory.of(context)
        const holder: { spectrum: Nullable<Float32Array> } = {spectrum: null}
        const display = factory.canvas(({context, width, height}) => {
            const {spectrum} = holder
            if (isNull(spectrum)) {return}
            context.clearRect(0, 0, width, height)
            const numBins = spectrum.length
            const freqStep = project.sampleRate / (numBins << 1)
            const freqToX = (freq: number): number => Math.log(freq / MinFrequency) / Math.log(MaxFrequency / MinFrequency) * width
            const dbToY = (db: number): number => (1.0 - (db - MinDecibel) / (MaxDecibel - MinDecibel)) * height
            const startY = dbToY(gainToDb(spectrum[0]))
            const walk: { x0: int, lastEnergy: number, currentEnergy: number, minY: number } =
                {x0: 0, lastEnergy: spectrum[0], currentEnergy: spectrum[0], minY: Math.min(height, startY)}
            const path2D = new Path2D()
            path2D.moveTo(0, startY)
            for (let i = 1; i < numBins; ++i) {
                const energy = spectrum[i]
                if (walk.currentEnergy < energy) {walk.currentEnergy = energy}
                const unclipped = freqToX(i * freqStep) | 0
                const x1 = Math.min(unclipped, width)
                if (unclipped > width) {
                    i = numBins
                }
                if (walk.x0 < x1) {
                    const xn = x1 - walk.x0
                    const scale = 1.0 / xn
                    const y1 = dbToY(gainToDb(walk.lastEnergy))
                    const y2 = dbToY(gainToDb(walk.currentEnergy))
                    walk.minY = Math.min(walk.minY, y2)
                    for (let x = 1; x <= xn; ++x) {path2D.lineTo(walk.x0 + x, linear(y1, y2, x * scale))}
                    walk.lastEnergy = walk.currentEnergy
                    walk.currentEnergy = 0.0
                }
                walk.x0 = x1
            }
            context.lineWidth = 1
            context.strokeStyle = theme.display(0.80)
            context.stroke(path2D)
            path2D.lineTo(width, height)
            path2D.lineTo(0, height)
            path2D.closePath()
            const gradient = context.createLinearGradient(0, walk.minY, 0, height)
            gradient.addColorStop(0, theme.display(0.25))
            gradient.addColorStop(1, "transparent")
            context.fillStyle = gradient
            context.fill(path2D)
        })
        lifecycle.own(project.floats(0xFFF, values => {
            holder.spectrum = values
            display.update()
        }))
        display.element.classList.add("spectrum")
        return display.element
    }
}
