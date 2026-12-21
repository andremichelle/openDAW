import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {OpenDrumSynth} from "./OpenDrumSynth"

// Paints a hit's picture and a dot on its level curve per sounding hit (`positions` in seconds, -1 ends the list)
export namespace OpenDrumDisplay {
    export const paint = (context: CanvasRenderingContext2D, width: number, height: number, pixelRatio: number,
                          picture: OpenDrumSynth.Picture, positions: Float32Array, theme: PluginEditorContext.Theme): void => {
        const middle = height / 2
        const columns = OpenDrumSynth.Columns
        const {length, span, peaks, envelope, pitch} = picture
        const lastColumn = length / (span * OpenDrumSynth.SampleRate) * columns
        context.fillStyle = theme.color("shadow", 0.2)
        context.fillRect(0, Math.round(middle), width, pixelRatio)
        context.fillStyle = theme.color("blue", 0.6)
        for (let x = 0; x < width; x++) {
            const from = Math.floor(x / width * columns)
            const to = Math.min(columns, Math.max(from + 1, Math.floor((x + 1) / width * columns)))
            if (from >= lastColumn) {break}
            const range = {min: 0.0, max: 0.0}
            for (let column = from; column < to; column++) {
                range.min = Math.min(range.min, peaks[column * 2])
                range.max = Math.max(range.max, peaks[column * 2 + 1])
            }
            const top = middle - Math.min(1.0, range.max) * (middle - pixelRatio)
            const bottom = middle - Math.max(-1.0, range.min) * (middle - pixelRatio)
            context.fillRect(x, top, 1, Math.max(pixelRatio, bottom - top))
        }
        const curve = (values: Float32Array, style: string, dash: ReadonlyArray<number>): void => {
            if (values.length === 0) {return}
            context.strokeStyle = style
            context.lineWidth = pixelRatio
            context.setLineDash(dash.map(value => value * pixelRatio))
            context.beginPath()
            for (let x = 0; x < width; x++) {
                const index = Math.min(Math.floor(x / width * values.length), values.length - 1)
                const y = middle - values[index] * (middle - pixelRatio)
                if (x === 0) {context.moveTo(x, y)} else {context.lineTo(x, y)}
            }
            context.stroke()
        }
        curve(envelope, theme.color("white", 0.9), [])
        curve(pitch, theme.color("blue"), [3, 2])
        context.setLineDash([])
        context.fillStyle = theme.color("white")
        for (const seconds of positions) {
            if (seconds < 0.0) {break}
            const column = Math.floor(seconds / span * columns)
            if (column >= columns) {continue}
            const y = middle - envelope[column] * (middle - pixelRatio)
            context.beginPath()
            context.arc(column / columns * width, y, 2.5 * pixelRatio, 0, Math.PI * 2)
            context.fill()
        }
    }
}
