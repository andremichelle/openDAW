import {int, unitValue} from "@opendaw/lib-std"
import {PeaksPainter} from "@opendaw/lib-fusion"
import {CanvasPainter, TimelineRange} from "@opendaw/studio-core"

import {NanoFields, PlayfieldSampleBoxAdapter} from "@opendaw/studio-adapters"

export namespace SlotUtils {
    const FullView = {min: 0.0, max: 1.0} as const

    export const color = (semitone: int) => `hsl(${semitone / 13 * 360}, 100%, 70%)`

    export const waveform = ({context, width, height}: CanvasPainter,
                             sample: NanoFields.View | PlayfieldSampleBoxAdapter,
                             semitone: int, forceBounds: boolean = false,
                             view: Pick<TimelineRange, "min" | "max"> = FullView): void => sample.file().match({
        none: () => context.clearRect(0, 0, width, height),
        some: file => {
            context.clearRect(0, 0, width, height)
            file.getOrCreateLoader().peaks.ifSome(peaks => {
                const {numFrames, numChannels} = peaks
                const {sampleStart, sampleEnd} = sample.namedParameter
                const wd = (width - 1) * devicePixelRatio
                const start = Math.min(sampleStart.getValue(), sampleEnd.getValue())
                const end = Math.max(sampleStart.getValue(), sampleEnd.getValue())
                const toX = (position: unitValue): number => (position - view.min) / (view.max - view.min) * wd
                const rowHeight = height * devicePixelRatio / numChannels
                const renderRange = (from: unitValue, to: unitValue): void => {
                    const visibleFrom = Math.max(from, view.min)
                    const visibleTo = Math.min(to, view.max)
                    if (visibleTo <= visibleFrom) {return}
                    for (let channelIndex = 0; channelIndex < numChannels; channelIndex++) {
                        layout.u0 = visibleFrom * numFrames
                        layout.u1 = visibleTo * numFrames
                        layout.x0 = toX(visibleFrom)
                        layout.x1 = toX(visibleTo)
                        layout.y0 = rowHeight * channelIndex
                        layout.y1 = rowHeight * (channelIndex + 1)
                        PeaksPainter.renderPixelStrips(context, peaks, channelIndex, layout)
                    }
                }
                context.fillStyle = color(semitone)
                renderRange(start, end)
                if (start > 0.0 || forceBounds) {
                    context.fillRect(Math.round(toX(start)), 0, 1, height * devicePixelRatio)
                }
                if (end < 1.0 || forceBounds) {
                    context.fillRect(Math.round(toX(end)), 0, 1, height * devicePixelRatio)
                }
                context.globalAlpha = 0.25
                renderRange(0.0, start)
                renderRange(end, 1.0)
                context.globalAlpha = 1.0
            })
        }
    })

    export const SilenceLevel = 0.001

    // a pad's oscilloscope scaled to `peak`, a thin centre line while silent
    export const scope = ({context, actualWidth, actualHeight, devicePixelRatio}: CanvasPainter, values: Float32Array,
                          peak: number, semitone: int): void => {
        const center = actualHeight / 2
        context.strokeStyle = color(semitone)
        context.beginPath()
        if (peak < SilenceLevel) {
            context.globalAlpha = 0.5
            context.lineWidth = devicePixelRatio * 0.5
            context.moveTo(0, center)
            context.lineTo(actualWidth, center)
        } else {
            const scale = 0.9 / values.reduce((max, value) => Math.max(max, Math.abs(value)), peak)
            context.lineWidth = devicePixelRatio
            values.forEach((value, index) => {
                const x = index / (values.length - 1) * actualWidth
                const y = center - value * scale * center
                if (index === 0) {context.moveTo(x, y)} else {context.lineTo(x, y)}
            })
        }
        context.stroke()
        context.globalAlpha = 1.0
    }

    const layout: PeaksPainter.Layout = {u0: 0.0, u1: 0.0, x0: 0.0, x1: 0.0, v0: +1.1, v1: -1.1, y0: 0.0, y1: 0.0}
}