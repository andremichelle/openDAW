import {Option, unitValue} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"

export type Region = { start: unitValue, end: unitValue }
export type LoopRange = { lo: unitValue, hi: unitValue, fade: unitValue }

// Nano's sample display: the played region, the loop and its fades over the sample's peaks
export namespace Waveform {
    export const regionOf = ({parameters}: PluginEditorContext): Region => {
        const [sampleStart, sampleEnd] = [parameters.number("sampleStart"), parameters.number("sampleEnd")]
        return {
            start: Math.min(sampleStart.getValue(), sampleEnd.getValue()),
            end: Math.max(sampleStart.getValue(), sampleEnd.getValue())
        }
    }

    // the loop range as the device resolves it: clamped into the region, the whole region when degenerate,
    // the fade clamped to half the range
    export const loopRangeOf = (context: PluginEditorContext): Option<LoopRange> => {
        const {parameters, project, fields} = context
        return project.audioFile(fields.pointer("file")).flatMap(file => file.info).map(({numFrames, sampleRate}) => {
            const [loopStart, loopEnd, loopFade] = ["loopStart", "loopEnd", "loopFade"].map(path => parameters.number(path))
            const {start, end} = regionOf(context)
            const l0 = Math.max(Math.min(loopStart.getValue(), loopEnd.getValue()), start)
            const l1 = Math.min(Math.max(loopStart.getValue(), loopEnd.getValue()), end)
            const [lo, hi] = (l1 - l0) * numFrames < 1.0 ? [start, end] : [l0, l1]
            const fade = Math.min(loopFade.getValue() * sampleRate / numFrames, (hi - lo) * 0.5)
            return {lo, hi, fade}
        })
    }

    export const paint = (context: PluginEditorContext,
                          {context: canvas, devicePixelRatio, width, height}: PluginEditorContext.Canvas): void => {
        const {project, fields, parameters, theme} = context
        canvas.clearRect(0, 0, width, height)
        project.audioFile(fields.pointer("file")).flatMap(file => file.peaks).ifSome(peaks => {
            const {numFrames, numChannels} = peaks
            const {start, end} = regionOf(context)
            const wd = width - devicePixelRatio
            const fullHeight = height
            const rowHeight = fullHeight / numChannels
            const layout: PluginEditorContext.PeaksLayout = {u0: 0.0, u1: 0.0, x0: 0.0, x1: 0.0, v0: +1.1, v1: -1.1, y0: 0.0, y1: 0.0}
            const renderRange = (from: number, to: number, xFrom: number, xTo: number) => {
                for (let channelIndex = 0; channelIndex < numChannels; channelIndex++) {
                    layout.u0 = from
                    layout.u1 = to
                    layout.x0 = xFrom
                    layout.x1 = xTo
                    layout.y0 = rowHeight * channelIndex
                    layout.y1 = rowHeight * (channelIndex + 1)
                    peaks.paint(canvas, channelIndex, layout)
                }
            }
            const u0 = start * numFrames
            const u1 = end * numFrames
            const x0 = start * wd
            const x1 = end * wd
            canvas.fillStyle = theme.color("blue")
            renderRange(u0, u1, x0, x1)
            canvas.fillRect(Math.round(x0), 0, 1, fullHeight)
            canvas.fillRect(Math.round(x1), 0, 1, fullHeight)
            canvas.globalAlpha = 0.25
            if (u0 > 0.0) {renderRange(0.0, u0, 0.0, x0)}
            if (u1 < numFrames) {renderRange(u1, numFrames, x1, wd)}
            canvas.globalAlpha = 1.0
            if (parameters.boolean("loop").getValue()) {
                loopRangeOf(context).ifSome(({lo, hi, fade}) => {
                    const xLo = Math.round(lo * wd)
                    const xHi = Math.round(hi * wd)
                    const xFadeIn = Math.round((lo + fade) * wd)
                    const xFadeOut = Math.round((hi - fade) * wd)
                    canvas.fillStyle = theme.color("green")
                    canvas.globalAlpha = 0.2
                    canvas.fillRect(xLo, 0, xFadeIn - xLo, fullHeight)
                    canvas.fillRect(xFadeOut, 0, xHi - xFadeOut, fullHeight)
                    canvas.globalAlpha = 1.0
                    canvas.fillRect(xLo, 0, 1, fullHeight)
                    canvas.fillRect(xHi, 0, 1, fullHeight)
                })
            }
        })
    }
}
