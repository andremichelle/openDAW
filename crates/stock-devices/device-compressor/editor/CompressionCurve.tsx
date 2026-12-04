import css from "./CompressionCurve.sass?inline"
import {AnimationFrame, Html} from "@opendaw/lib-dom"
import {TAU} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {GainComputer} from "@opendaw/lib-dsp/ctagdrc"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {Vertical} from "./Vertical"

const className = Html.adoptStyleSheet(css, "CompressionCurve")

// the transfer curve with the knee, a dot at the current input level (values: input, reduction, output in dB)
export const CompressionCurve = (context: PluginEditorContext, values: Float32Array): HTMLElement => {
    const {lifecycle, parameters, theme} = context
    const factory = DefaultFactory.of(context)
    const {innerHeight: size, scale} = Vertical
    const [threshold, ratio, knee] = ["threshold", "ratio", "knee"].map(name => parameters.number(name))
    const numSegments = 7
    const segmentSize = size / numSegments
    const gridColor = theme.grid(0.12)
    const computer = new GainComputer()
    const canvasPainter = factory.canvas(({context, devicePixelRatio}) => {
        context.scale(devicePixelRatio, devicePixelRatio)
        context.save()
        context.lineWidth = 1.0 / devicePixelRatio
        context.beginPath()
        for (let i = 1; i < numSegments; i++) {
            const pos = Math.round(i * segmentSize)
            context.moveTo(pos, 0)
            context.lineTo(pos, size)
            context.moveTo(0, pos)
            context.lineTo(size, pos)
        }
        context.strokeStyle = gridColor
        context.stroke()
        const drawPath = (x0: number, x1: number, stroke: boolean): void => {
            const path2D = new Path2D()
            for (let x = x0; x <= x1; x++) {
                const db = scale.normToUnit(1.0 - x / size)
                const cp = computer.applyCompression(-db) - db
                const y = Math.min(scale.unitToNorm(-cp) * size, size)
                if (x === 0) {
                    path2D.moveTo(x, y)
                } else {
                    path2D.lineTo(x, y)
                }
            }
            if (stroke) {
                context.lineWidth = 1.5
                context.fillStyle = theme.display(0.08)
                context.strokeStyle = theme.display(0.80)
                context.stroke(path2D)
            }
            path2D.lineTo(x1, size)
            path2D.lineTo(x0, size)
            path2D.closePath()
            context.fill(path2D)
        }
        drawPath(0, size, true)
        const kneeValue = knee.getValue()
        if (kneeValue > 0.0) {
            const thresholdValue = threshold.getValue()
            const x0 = (1.0 - scale.unitToNorm(-thresholdValue + kneeValue * 0.5)) * size
            const x1 = (1.0 - scale.unitToNorm(-thresholdValue - kneeValue * 0.5)) * size
            drawPath(Math.max(x0, 0), Math.min(x1, size), false)
        }
        const input = values[0]
        const x = (1.0 - scale.unitToNorm(-input)) * size
        const cp = computer.applyCompression(input) + input
        const y = Math.min(scale.unitToNorm(-cp) * size, size)
        context.beginPath()
        context.arc(x, y, 3, 0.0, TAU)
        context.fillStyle = theme.display(0.80)
        context.fill()
        context.restore()
    })
    lifecycle.ownAll(
        AnimationFrame.add(() => canvasPainter.update()),
        threshold.catchupAndSubscribe(owner => {
            computer.setThreshold(owner.getValue())
            canvasPainter.update()
        }),
        ratio.catchupAndSubscribe(owner => {
            computer.setRatio(owner.getValue())
            canvasPainter.update()
        }),
        knee.catchupAndSubscribe(owner => {
            computer.setKnee(owner.getValue())
            canvasPainter.update()
        })
    )
    return <div className={className}>{canvasPainter.element}</div>
}
