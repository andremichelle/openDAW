import {Option, Range, unitValue} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {WaveformZoom} from "./WaveformZoom"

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

    // the loop range as the device resolves it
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

    export const paint = (context: PluginEditorContext, range: Range,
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
            const toX = (position: unitValue): number => WaveformZoom.toUnit(range, position) * wd
            const renderRange = (from: unitValue, to: unitValue) => {
                const visibleFrom = Math.max(from, range.min)
                const visibleTo = Math.min(to, range.max)
                if (visibleTo <= visibleFrom) {return}
                for (let channelIndex = 0; channelIndex < numChannels; channelIndex++) {
                    layout.u0 = visibleFrom * numFrames
                    layout.u1 = visibleTo * numFrames
                    layout.x0 = toX(visibleFrom)
                    layout.x1 = toX(visibleTo)
                    layout.y0 = rowHeight * channelIndex
                    layout.y1 = rowHeight * (channelIndex + 1)
                    peaks.paint(canvas, channelIndex, layout)
                }
            }
            canvas.fillStyle = theme.color("blue")
            renderRange(start, end)
            canvas.fillRect(Math.round(toX(start)), 0, 1, fullHeight)
            canvas.fillRect(Math.round(toX(end)), 0, 1, fullHeight)
            canvas.globalAlpha = 0.25
            renderRange(0.0, start)
            renderRange(end, 1.0)
            canvas.globalAlpha = 1.0
            if (parameters.boolean("loop").getValue()) {
                loopRangeOf(context).ifSome(({lo, hi, fade}) => {
                    const xLo = Math.round(toX(lo))
                    const xHi = Math.round(toX(hi))
                    const xFadeIn = Math.round(toX(lo + fade))
                    const xFadeOut = Math.round(toX(hi - fade))
                    canvas.fillStyle = theme.color("green")
                    canvas.globalAlpha = 0.2
                    canvas.fillRect(xLo, 0, xFadeIn - xLo, fullHeight)
                    canvas.fillRect(xFadeOut, 0, xHi - xFadeOut, fullHeight)
                    canvas.globalAlpha = 1.0
                    canvas.fillRect(xLo, 0, 1, fullHeight)
                    canvas.fillRect(xHi, 0, 1, fullHeight)
                })
            }
            if (WaveformZoom.isZoomed(range)) {
                const barHeight = 2 * devicePixelRatio
                canvas.fillStyle = theme.color("shadow")
                canvas.fillRect(range.min * width, height - barHeight, Math.max(range.length * width, barHeight), barHeight)
            }
        })
    }
}
