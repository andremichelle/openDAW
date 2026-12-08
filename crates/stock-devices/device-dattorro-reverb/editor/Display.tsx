import css from "./Display.sass?inline"
import {AnimationFrame, Context2d, Html} from "@opendaw/lib-dom"
import {TAU} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"

const className = Html.adoptStyleSheet(css, "Display")

type Particle = {
    unitX: number
    unitY: number
    unitZ: number
    energy: number
}

// boxes receding with the decay, narrowed by the bandwidth, particles flying in on the input peaks
export const Display = (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, theme, project} = context
    const factory = DefaultFactory.of(context)
    const [bandwidth, decay, damping] = ["bandwidth", "decay", "damping"].map(name => parameters.number(name))
    const peaks = {max: 0.0}
    return (
        <div className={Html.buildClassList(className, "display")}>
            {((): HTMLCanvasElement => {
                const padding = 8
                const perspective = (x: number, z: number, focalLength: number): number =>
                    x * focalLength / (focalLength + z)
                const particles: Array<Particle> = Array.from({length: 500}, () => ({
                    unitX: (Math.random() - Math.random()) * 0.5 + 0.5,
                    unitY: (Math.random() - Math.random()) * 0.25 + 0.75, // push to center
                    unitZ: Math.random(),
                    energy: 0.0
                }))
                const display = factory.canvas(({context, width: actualWidth, height: actualHeight, devicePixelRatio}) => {
                    const x1 = actualWidth - padding
                    const y1 = actualHeight - padding
                    const decayValue = decay.getControlledValue()
                    const alphaExp = 1.0 + damping.getControlledValue() * 4.0
                    context.lineWidth = 1.0 / devicePixelRatio
                    context.strokeStyle = theme.display()
                    const cx = x1 * 0.5
                    const cy = y1 * 0.5
                    const numberOfBoxes = 24
                    const focalLength = 500.0
                    const maxZ = numberOfBoxes * (10.0 + decayValue * 90.0)
                    const x0 = padding + cx * (0.75 - bandwidth.getControlledValue() * 0.75)
                    const y0 = padding
                    for (let i = 0; i < numberOfBoxes; i++) {
                        const z = i * (10.0 + decayValue * 90.0)
                        const x = perspective(x0 - cx, z, focalLength) + cx
                        const y = perspective(y0 - cy, z, focalLength) + cy
                        const scale = focalLength / (focalLength + z)
                        const width = (cx - x0) * 2.0 * scale
                        const height = (cy - y0) * 2.0 * scale
                        context.globalAlpha = (1.0 - i / numberOfBoxes) ** alphaExp
                        Context2d.strokeRoundedRect(context, x, y, width, height, 8)
                    }
                    context.fillStyle = theme.display()
                    for (const particle of particles) {
                        const worldX = x0 + particle.unitX * 2.0 * (cx - x0)
                        const worldY = y0 + particle.unitY * 2.0 * (cy - y0)
                        const worldZ = particle.unitZ * maxZ
                        const x = perspective(worldX - cx, worldZ, focalLength) + cx
                        const y = perspective(worldY - cy, worldZ, focalLength) + cy
                        const scale = focalLength / (focalLength + worldZ)
                        context.globalAlpha = particle.energy * 0.5
                        context.beginPath()
                        context.arc(x, y, 2.0 * scale, 0.0, TAU)
                        context.fill()
                    }
                    particles.forEach(particle => {
                        particle.unitZ += 0.01
                        if (particle.unitZ > 1.0) {
                            particle.unitZ -= 1.0
                            particle.energy = peaks.max
                        } else {
                            particle.energy *= 0.98
                        }
                    })
                    peaks.max *= 0.96
                })
                lifecycle.ownAll(
                    bandwidth.subscribe(display.update),
                    decay.subscribe(display.update),
                    AnimationFrame.add(display.update),
                    project.floats(undefined, ([left, right]) => {peaks.max = Math.max(peaks.max, left, right)})
                )
                return display.element
            })()}
        </div>
    )
}