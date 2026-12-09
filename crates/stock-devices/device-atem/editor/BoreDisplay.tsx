import css from "./BoreDisplay.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {AtemHelp} from "./AtemHelp"
import {AtemNames} from "./AtemNames"

const className = Html.adoptStyleSheet(css, "AtemBoreDisplay")

const Margin = {top: 10, left: 10, right: 8, bottom: 10}
const MaxHoles = 9

type Construct = {
    context: PluginEditorContext
}

export const BoreDisplay = ({context}: Construct) => {
    const {lifecycle, parameters, project, theme, ui} = context
    const factory = DefaultFactory.of(context)
    const [mouthpiece, bore, position, harmonic, holes, bell, breath, bugle, diameter] =
        ["mouthpiece", "bore", "position", "harmonic", "holes", "bell", "breath", "bugle", "diameter"].map(name => parameters.number(name))
    const name: HTMLElement = <span/>
    const mouthpieceEntries = (): ReadonlyArray<PluginEditorContext.MenuEntry> => AtemNames.Mouthpieces.map((label, index) => ({
        label, checked: index === mouthpiece.getValue(), action: () => context.edit(() => mouthpiece.setValue(index))
    }))
    const chooser: HTMLElement = ui.parameter(factory.menuButton(name, mouthpieceEntries,
        {tinyTriangle: true, colored: false, pointer: true}), mouthpiece, {change: false})
    lifecycle.own(ui.tooltip(chooser, () => AtemHelp.of("mouthpiece", mouthpiece.getControlledValue())))
    const footer: HTMLElement = <div className="footer"/>
    const live = {breath: 0.0, level: 0.0}
    const display = factory.canvas(({devicePixelRatio, context: graphics, width, height}) => {
        const kind = mouthpiece.getControlledValue()
        const boreName = AtemNames.boreName(kind, bore.getControlledValue())
        const conical = boreName === "Conical"
        const vessel = boreName === "Vessel"
        const flare = vessel ? 0.0 : bell.getControlledValue()
        const left = Margin.left * devicePixelRatio
        const right = width - Margin.right * devicePixelRatio
        const center = height / 2
        const room = (height - (Margin.top + Margin.bottom) * devicePixelRatio) / 2
        const bellStart = right - (right - left) * (0.12 + 0.18 * flare)
        const apex = conical ? 0.18 + 0.12 * position.getControlledValue() : 0.4
        const girth = 0.8 + 0.4 * diameter.getControlledValue()
        const tube = (along: number): number => {
            if (boreName === "Hybrid") {return along < 0.6 ? 0.4 : 0.4 + 0.15 * (along - 0.6) / 0.4}
            if (boreName === "Flared") {return 0.3 + 0.25 * Math.pow(along, 2.0)}
            return conical ? apex + (0.55 - apex) * along : 0.4
        }
        const radiusAt = (x: number): number => {
            if (vessel) {
                const along = (x - left) / (right - left)
                return room * Math.max(0.08, 0.95 * Math.sqrt(Math.max(0.0, 1.0 - Math.pow(2.0 * along - 1.0, 2.0))))
            }
            const along = (x - left) / (bellStart - left)
            if (x <= bellStart) {return room * girth * tube(along)}
            const into = (x - bellStart) / (right - bellStart)
            const start = girth * tube(1.0)
            return room * (start + (0.6 + flare * 0.4 - start) * Math.pow(into, 2.2 - flare))
        }
        const steps = 48
        const outline = (sign: number) => {
            for (let step = 0; step <= steps; step++) {
                const x = left + (right - left) * step / steps
                const y = center + sign * radiusAt(x)
                if (step === 0) {graphics.moveTo(x, y)} else {graphics.lineTo(x, y)}
            }
        }
        const glow = Math.min(1.0, live.breath * 1.4)
        graphics.beginPath()
        outline(-1)
        for (let step = steps; step >= 0; step--) {
            const x = left + (right - left) * step / steps
            graphics.lineTo(x, center + radiusAt(x))
        }
        graphics.closePath()
        graphics.fillStyle = theme.display(0.06 + 0.3 * glow)
        graphics.fill()
        graphics.lineWidth = devicePixelRatio
        graphics.strokeStyle = theme.display(0.8)
        graphics.beginPath()
        outline(-1)
        graphics.stroke()
        graphics.beginPath()
        outline(1)
        graphics.stroke()
        if (boreName === "Stopped") {
            graphics.lineWidth = 2 * devicePixelRatio
            graphics.beginPath()
            graphics.moveTo(right, center - radiusAt(right))
            graphics.lineTo(right, center + radiusAt(right))
            graphics.stroke()
            graphics.lineWidth = devicePixelRatio
        }
        const open = Math.round(holes.getControlledValue() * MaxHoles)
        for (let hole = 0; hole < MaxHoles; hole++) {
            const x = vessel
                ? left + (right - left) * (0.25 + 0.5 * hole / (MaxHoles - 1))
                : left + (bellStart - left) * (0.32 + 0.64 * hole / (MaxHoles - 1))
            graphics.beginPath()
            graphics.arc(x, center - radiusAt(x), 1.8 * devicePixelRatio, 0, Math.PI * 2)
            if (hole >= MaxHoles - open) {
                graphics.fillStyle = theme.color("cream")
                graphics.fill()
            } else {
                graphics.strokeStyle = theme.grid(0.5)
                graphics.stroke()
            }
        }
        graphics.strokeStyle = theme.color("orange")
        graphics.fillStyle = theme.color("orange")
        const mouth = radiusAt(left)
        graphics.beginPath()
        if (kind === AtemNames.Jet || vessel) {
            const x = left + (vessel ? right - left : bellStart - left) * 0.12
            graphics.ellipse(x, center - radiusAt(x), 3 * devicePixelRatio, 1.5 * devicePixelRatio, 0, 0, Math.PI * 2)
            graphics.fill()
        } else if (kind === AtemNames.EndBlown) {
            graphics.moveTo(left - 4 * devicePixelRatio, center - mouth - 3 * devicePixelRatio)
            graphics.lineTo(left, center - mouth)
            graphics.stroke()
        } else if (AtemNames.isLips(kind)) {
            graphics.moveTo(left, center - mouth)
            graphics.quadraticCurveTo(left - 8 * devicePixelRatio, center, left, center + mouth)
            graphics.stroke()
        } else if (kind === AtemNames.FreeReed) {
            graphics.moveTo(left - 7 * devicePixelRatio, center)
            graphics.lineTo(left, center)
            graphics.stroke()
        } else {
            graphics.moveTo(left, center - mouth)
            graphics.lineTo(left - 7 * devicePixelRatio, center + mouth * 0.2)
            if (kind === AtemNames.DoubleReed) {
                graphics.moveTo(left, center + mouth)
                graphics.lineTo(left - 7 * devicePixelRatio, center - mouth * 0.2)
            }
            graphics.stroke()
        }
        const pressure = 0.3 + 0.7 * breath.getControlledValue()
        graphics.fillStyle = theme.display(0.35 + 0.65 * glow)
        graphics.fillRect(left - 6 * devicePixelRatio, height - 4 * devicePixelRatio,
            (right - left) * pressure * Math.max(0.15, glow), 1.5 * devicePixelRatio)
    })
    const update = () => {
        const kind = mouthpiece.getControlledValue()
        const boreName = AtemNames.boreName(kind, bore.getControlledValue())
        name.textContent = AtemNames.Mouthpieces[kind] ?? AtemNames.Mouthpieces[0]
        const partial = bugle.getControlledValue() === 1 ? "Bugle" : `Partial ${harmonic.getControlledValue()}`
        footer.textContent = kind === AtemNames.Lips ? `${boreName} · ${partial}` : boreName
        display.update()
    }
    lifecycle.ownAll(
        ...[mouthpiece, bore, position, harmonic, holes, bell, breath, bugle, diameter].map(parameter => parameter.subscribe(update)),
        project.floats(0, values => {
            if (Math.abs(values[0] - live.breath) > 1.0e-3) {
                live.breath = values[0]
                live.level = values[1]
                display.update()
            }
        })
    )
    update()
    return (
        <div className={className}>
            <header>
                <div className="name">{chooser}</div>
                {display.element}
                {footer}
            </header>
        </div>
    )
}
