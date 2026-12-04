import css from "./VelocityEditor.sass?inline"
import {Arrays, int, linear, TAU, unitValue} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"

const className = Html.adoptStyleSheet(css, "VelocityEditor")

type Particle = { readonly original: unitValue, readonly computed: unitValue, lifeTime: int }

// Velocity's controls area: the notes travelling from their original to their computed velocity, the magnet's range
// and anchor, the six knobs
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, theme, project} = context
    const factory = DefaultFactory.of(context)
    const magnetPosition = parameters.number("magnetPosition")
    const magnetStrength = parameters.number("magnetStrength")
    const particleLifeTime = 20
    const velocities: Array<Particle> = []
    const display = factory.canvas(({context, devicePixelRatio, width: deviceWidth, height: deviceHeight}) => {
        const width = deviceWidth / devicePixelRatio
        const height = deviceHeight / devicePixelRatio
        const pad = 4
        const right = width - pad
        const bottom = height - pad
        context.save()
        context.scale(devicePixelRatio, devicePixelRatio)
        context.beginPath()
        context.setLineDash([2, 2])
        context.moveTo(pad, pad)
        context.lineTo(right, pad)
        context.moveTo(pad, bottom)
        context.lineTo(right, bottom)
        const gradient = context.createLinearGradient(pad, 0, right, 0)
        gradient.addColorStop(0.0, theme.grid(0.1))
        gradient.addColorStop(1.0, theme.grid(0.3))
        context.strokeStyle = gradient
        context.stroke()
        context.setLineDash(Arrays.empty())
        for (let index = velocities.length - 1; index >= 0; index--) {
            const {original, computed} = velocities[index]
            if (--velocities[index].lifeTime === 0) {
                velocities.splice(index, 1)
                continue
            }
            const x0 = pad + original * (width - pad * 2)
            const x1 = pad + computed * (width - pad * 2)
            context.beginPath()
            const mu = 1.0 - velocities[index].lifeTime / particleLifeTime
            context.arc(linear(x0, x1, mu), linear(pad, bottom, mu), 1, 0.0, TAU)
            context.fillStyle = theme.color("blue")
            context.fill()
        }
        const position = magnetPosition.getControlledValue()
        const strength = magnetStrength.getControlledValue()
        const minMagnet = position * strength
        const maxMagnet = 1.0 + (position - 1.0) * strength
        context.beginPath()
        context.lineWidth = 1.0 / devicePixelRatio
        context.moveTo(pad + minMagnet * (width - pad * 2), bottom)
        context.lineTo(pad + maxMagnet * (width - pad * 2), bottom)
        context.strokeStyle = theme.color("green")
        context.stroke()
        context.strokeStyle = "none"
        context.beginPath()
        context.arc(pad + position * (width - pad * 2) - 1.0 / devicePixelRatio, bottom, 2, 0.0, TAU)
        context.fillStyle = theme.color("green")
        context.fill()
        context.restore()
    })
    // each entry packs the original velocity in its low byte, the computed one in the next, a zero ends the list
    lifecycle.own(project.integers(0, array => {
        for (let index = 0; index < array.length; index++) {
            const element = array[index]
            if (element === 0) {break}
            velocities.push({original: (element & 0xFF) / 127.0, computed: ((element >> 8) & 0xFF) / 127.0, lifeTime: particleLifeTime})
        }
        display.update()
    }))
    const icon = (name: string, color: string): HTMLElement => {
        const element = factory.icon(name)
        element.classList.add(color)
        return element
    }
    return (
        <div className={className}>
            <div className="header">
                <div className="canvas">{display.element}</div>
                {icon("Magnet", "magnet")}
                {icon("Random", "random")}
                {icon("Add", "offset")}
            </div>
            {["magnetPosition", "magnetStrength", "randomSeed", "randomAmount", "offset", "mix"].map(name =>
                factory.knob(parameters.number(name), {anchor: name === "offset" ? 0.5 : 0.0}))}
        </div>
    )
}
