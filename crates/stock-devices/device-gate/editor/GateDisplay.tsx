import css from "./GateDisplay.sass?inline"
import {AnimationFrame, Html} from "@opendaw/lib-dom"
import {unitValue} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"

const className = Html.adoptStyleSheet(css, "GateDisplay")

const DB_MIN = -66.0
const DB_MAX = 6.0
const HISTORY_SIZE = 128 + 1

// input, output and envelope over the last frames against the threshold and return (values: input, output, envelope dB)
export const GateDisplay = (context: PluginEditorContext, values: Float32Array): HTMLElement => {
    const {lifecycle, parameters, theme} = context
    const factory = DefaultFactory.of(context)
    const inputHistory = new Float32Array(HISTORY_SIZE).fill(Number.MAX_VALUE)
    const outputHistory = new Float32Array(HISTORY_SIZE).fill(Number.MAX_VALUE)
    const envelopeHistory = new Float32Array(HISTORY_SIZE).fill(Number.MAX_VALUE)
    const cursor = {writeIndex: 0}
    const threshold = parameters.number("threshold")
    const returnParameter = parameters.number("return")
    const painter = factory.canvas(({context, width: actualWidth, height: actualHeight, devicePixelRatio}) => {
        context.clearRect(0, 0, actualWidth, actualHeight)
        const lineWidth = 2.0 / devicePixelRatio
        const normToY = (normalized: unitValue) => {
            return normalized === Number.NEGATIVE_INFINITY
                ? actualHeight + devicePixelRatio
                : actualHeight - actualHeight * normalized
        }
        const dbToY = (db: number): number => normToY(((db - DB_MIN) / (DB_MAX - DB_MIN)))
        inputHistory[cursor.writeIndex] = dbToY(values[0])
        outputHistory[cursor.writeIndex] = dbToY(values[1])
        envelopeHistory[cursor.writeIndex] = dbToY(values[2])
        cursor.writeIndex = (cursor.writeIndex + 1) % HISTORY_SIZE
        const inputPath = new Path2D()
        const outputPath = new Path2D()
        const envelopePath = new Path2D()
        for (let i = 0; i < HISTORY_SIZE; i++) {
            const bufferIndex = (cursor.writeIndex + i) % HISTORY_SIZE
            const x = (i / (HISTORY_SIZE - 1) * actualWidth)
            const inputY = inputHistory[bufferIndex]
            const outputY = outputHistory[bufferIndex]
            const envelopeY = envelopeHistory[bufferIndex]
            if (i === 0) {
                inputPath.moveTo(x, inputY)
                outputPath.moveTo(x, outputY)
                envelopePath.moveTo(x, envelopeY)
            } else {
                inputPath.lineTo(x, inputY)
                outputPath.lineTo(x, outputY)
                envelopePath.lineTo(x, envelopeY)
            }
        }
        context.strokeStyle = theme.display(0.4)
        context.lineWidth = lineWidth
        context.stroke(inputPath)
        inputPath.lineTo(actualWidth, actualHeight)
        inputPath.lineTo(0, actualHeight)
        const gradient = context.createLinearGradient(0, 0, 0, actualHeight)
        gradient.addColorStop(0, theme.display(0.3))
        gradient.addColorStop(1, "transparent")
        context.fillStyle = gradient
        context.fill(inputPath)
        context.strokeStyle = theme.display(1.0)
        context.lineWidth = lineWidth
        context.stroke(outputPath)
        outputPath.lineTo(actualWidth, actualHeight)
        outputPath.lineTo(0, actualHeight)
        context.fillStyle = gradient
        context.fill(outputPath)
        const envelopeGradient = context.createLinearGradient(0, 0, 0, actualHeight * 2)
        envelopeGradient.addColorStop(0, "white")
        envelopeGradient.addColorStop(1, "transparent")
        context.strokeStyle = envelopeGradient
        context.lineWidth = lineWidth
        context.stroke(envelopePath)
        const thresholdValue = threshold.getControlledValue()
        const returnValue = returnParameter.getControlledValue()
        const thresholdY = dbToY(thresholdValue)
        const returnY = dbToY(thresholdValue - returnValue)
        context.strokeStyle = theme.display(0.5)
        context.lineWidth = lineWidth
        context.beginPath()
        context.moveTo(0, thresholdY)
        context.lineTo(actualWidth, thresholdY)
        context.moveTo(0, returnY)
        context.lineTo(actualWidth, returnY)
        context.stroke()
        context.fillStyle = theme.display(0.03)
        context.fillRect(0, thresholdY, actualWidth, returnY - thresholdY)
    })
    painter.update()
    lifecycle.own(AnimationFrame.add(painter.update))
    return (
        <div classList={className}>
            {painter.element}
            <svg>
                {[0, 12, 24, 36, 48, 60].map(db => {
                    const normalized = (-db - DB_MIN) / (DB_MAX - DB_MIN)
                    return <text x="2"
                                 y={`${((1.0 - normalized) * 100)}%`}
                                 font-size="8" fill="rgba(255, 255, 255, 0.2)"
                                 dominant-baseline="middle">{db}</text>
                })}
            </svg>
        </div>
    )
}
