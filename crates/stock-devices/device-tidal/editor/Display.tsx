import css from "./Display.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {Arrays, TAU} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {TidalComputer} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"

const className = Html.adoptStyleSheet(css, "Display")

// the modulation curve of both channels over one cycle and its surroundings, dots at the playing phase
export const Display = (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, theme, project} = context
    const factory = DefaultFactory.of(context)
    const computer = new TidalComputer()
    const [depth, slope, symmetry, offset, channelOffset] = ["depth", "slope", "symmetry", "offset", "channelOffset"]
        .map(name => parameters.number(name))
    const state = {processorPhase: 0.0}
    const uMin = -0.5
    const uMax = 1.5
    const display = factory.canvas(({context, width: actualWidth, height: actualHeight, devicePixelRatio}) => {
        const processorPhase = state.processorPhase
        const fullOffset = offset.getControlledValue() / 360.0
        const channelPhase: number = channelOffset.getControlledValue() / 360.0
        const padding = devicePixelRatio * 2
        const top = padding
        const bottom = actualHeight - padding
        const xToValue = (x: number) => uMin + (x / actualWidth - uMin) * (uMax - uMin)
        const valueToX = (value: number) => (value - uMin) / (uMax - uMin) * actualWidth
        const valueToY = (value: number) => bottom + (top - bottom) * value
        computer.set(depth.getControlledValue(), slope.getControlledValue(), symmetry.getControlledValue())
        const x0 = valueToX(0.0)
        const x1 = valueToX(1.0)
        const y0 = valueToY(0.0)
        const y1 = valueToY(1.0)
        context.beginPath()
        context.moveTo(x0, y0)
        context.lineTo(x0, y1)
        context.moveTo(x1, y0)
        context.lineTo(x1, y1)
        context.setLineDash([3, 3])
        context.strokeStyle = theme.display(0.75)
        context.stroke()
        const curve = (u0: number, u1: number, opacity: number, phaseOffset: number) => {
            const ud = fullOffset + phaseOffset
            const x0 = valueToX(u0)
            const x1 = valueToX(u1)
            const path = new Path2D()
            path.moveTo(x0, valueToY(computer.compute(u0 + ud)))
            for (let x = x0; x <= x1; x++) {
                path.lineTo(x, valueToY(computer.compute(xToValue(x) + ud)))
            }
            context.strokeStyle = theme.display(opacity * 0.75)
            context.stroke(path)
            path.lineTo(x1, actualHeight)
            path.lineTo(x0, actualHeight)
            const gradient = context.createLinearGradient(0, top, 0, bottom)
            gradient.addColorStop(0.0, theme.display(0.08))
            gradient.addColorStop(1.0, theme.display(0.02))
            context.fillStyle = gradient
            context.fill(path)
        }
        context.lineWidth = 2.0
        context.setLineDash(Arrays.empty())
        curve(uMin, 0.0, 0.30, 0.0)
        curve(0.0, 1.0, 0.90, 0.0)
        curve(1.0, uMax, 0.30, 0.0)
        curve(uMin, 0.0, 0.10, channelPhase)
        curve(0.0, 1.0, 0.20, channelPhase)
        curve(1.0, uMax, 0.10, channelPhase)
        const dot = (phase: number, offset: number, opacity: number) => {
            const u = phase - Math.floor(phase)
            const x = valueToX(u)
            const y = valueToY(computer.compute(u + offset))
            context.beginPath()
            context.arc(x, y, 4.0, 0.0, TAU)
            context.fillStyle = theme.display(opacity)
            context.fill()
        }
        context.strokeStyle = "none"
        dot(processorPhase, fullOffset, 1.0)
        dot(processorPhase, fullOffset + channelPhase, 0.2)
    })
    lifecycle.ownAll(
        ...[depth, slope, symmetry, offset, channelOffset].map(parameter => parameter.subscribe(display.update)),
        project.float(0, value => {
            if (state.processorPhase !== value) {
                state.processorPhase = value
                display.update()
            }
        })
    )
    return <div className={className}>{display.element}</div>
}