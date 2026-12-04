import css from "./WaveshaperEditor.sass?inline"
import {Arrays} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {dbToGain, Waveshaper} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"

const className = Html.adoptStyleSheet(css, "WaveshaperEditor")

// Waveshaper's controls area: the transfer curve at the current input gain with the equation menu, input, mix, output
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, fields, theme} = context
    const factory = DefaultFactory.of(context)
    const inputGain = parameters.number("inputGain")
    const equation = fields.string("equation")
    const display = factory.canvas(({context, devicePixelRatio, width, height}) => {
        const range = 1.5
        const inputGainValue = dbToGain(inputGain.getControlledValue())
        const name = equation.getValue()
        // unknown names play as tanh in the engine (Equation::from_name)
        const shape = Waveshaper.Equations.find(entry => entry === name) ?? "tanh"
        const toX = (value: number) => ((value + range) / (2.0 * range)) * width
        const toY = (value: number) => ((range - value) / (2.0 * range)) * height
        context.save()
        const dash = 2 * devicePixelRatio
        context.setLineDash([dash, dash])
        context.lineWidth = devicePixelRatio
        context.beginPath()
        context.moveTo(toX(0), 0)
        context.lineTo(toX(0), height)
        context.moveTo(0, toY(0))
        context.lineTo(width, toY(0))
        context.strokeStyle = theme.display(0.25)
        context.stroke()
        context.beginPath()
        context.moveTo(toX(-range), toY(-range))
        context.lineTo(toX(range), toY(range))
        context.strokeStyle = theme.display(0.25)
        context.stroke()
        const zeroY = toY(0)
        const path = new Path2D()
        context.setLineDash(Arrays.empty())
        context.lineWidth = devicePixelRatio
        path.moveTo(toX(-range), toY(Waveshaper.apply(-range * inputGainValue, shape)))
        for (let px = 1; px <= width; px++) {
            const x = -range + (px / width) * 2.0 * range
            path.lineTo(toX(x), toY(Waveshaper.apply(x * inputGainValue, shape)))
        }
        context.strokeStyle = theme.display(0.75)
        context.stroke(path)
        path.lineTo(toX(range), zeroY)
        path.lineTo(toX(-range), zeroY)
        const gradient = context.createLinearGradient(0, toY(1), 0, toY(-1))
        gradient.addColorStop(0, theme.display(0.0))
        gradient.addColorStop(0.5, theme.display(0.12))
        gradient.addColorStop(1, theme.display(0.0))
        context.fillStyle = gradient
        context.fill(path)
        context.restore()
    })
    lifecycle.ownAll(inputGain.catchupAndSubscribe(display.update), equation.catchupAndSubscribe(display.update))
    return (
        <div className={className}>
            <div className="display">
                <div className="equation-select">
                    {factory.dropDown(equation, Waveshaper.Equations, {label: value => value.toUpperCase(), width: "72px"})}
                </div>
                {display.element}
            </div>
            <div className="input">{factory.knob(inputGain, {anchor: 0.0})}</div>
            <div className="mix">{factory.knob(parameters.number("mix"), {anchor: 1.0})}</div>
            <div className="output">{factory.knob(parameters.number("outputGain"), {anchor: 0.5})}</div>
        </div>
    )
}
