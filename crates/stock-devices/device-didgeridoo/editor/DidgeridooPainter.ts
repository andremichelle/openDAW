import {int, unitValue} from "@opendaw/lib-std"
import {DroneStage} from "../../synth-parts/editor/DroneStage"
import {DidgeridooCalls} from "./DidgeridooCalls"

type Scene = {
    readonly level: number
    readonly plays: boolean
    readonly seconds: number
    readonly pressed: ReadonlyArray<int>
    readonly tongue: unitValue
    readonly open: unitValue
    /** the accent of the rhythm */
    readonly push: unitValue
}

type Ring = { readonly start: number, readonly strength: number }

/** draws the evening, the painted tube and the circle of the mouth */
export class DidgeridooPainter {
    static readonly #Turn = Math.PI * 2
    static readonly #Stars = Array.from({length: 70}, (_, index) => ({x: (index * 0.6180339) % 1, y: (index * 0.7548776) % 1 * 0.55, size: 0.6 + index % 5 * 0.25}))
    // from the mouth to the bell
    static readonly #Tube = {x: 455, y: 330, length: 610, angle: -0.2, thin: 24, wide: 50} as const
    static readonly #Bands: ReadonlyArray<readonly [at: number, color: string]> =
        [[0.1, "#c8452c"], [0.22, "#e9a03b"], [0.36, "#f2e3c2"], [0.5, "#c8452c"], [0.64, "#e9a03b"], [0.78, "#f2e3c2"], [0.9, "#c8452c"]]

    readonly #rings: Array<Ring> = []
    #glow: number = 0
    #lastRing: number = 0

    paintSky(context: CanvasRenderingContext2D, width: number, height: number): void {
        const sky = context.createLinearGradient(0, 0, 0, height)
        sky.addColorStop(0, "#141231")
        sky.addColorStop(0.35, "#472350")
        sky.addColorStop(0.62, "#a8443f")
        sky.addColorStop(0.76, "#e98a45")
        sky.addColorStop(0.765, "#5a2219")
        sky.addColorStop(1, "#2a0f10")
        context.fillStyle = sky
        context.fillRect(0, 0, width, height)
        const unit = height / DroneStage.Height
        context.fillStyle = "#fff4dc"
        DidgeridooPainter.#Stars.forEach(({x, y, size}) => {
            context.globalAlpha = 0.75 - y
            context.beginPath()
            context.arc(x * width, y * height, Math.max(0.4, size * unit * 1.6), 0, DidgeridooPainter.#Turn)
            context.fill()
        })
        context.globalAlpha = 1
        // the big rock on the horizon
        const horizon = height * 0.765
        context.fillStyle = "#6b2a24"
        context.beginPath()
        context.moveTo(width * 0.5, horizon)
        context.bezierCurveTo(width * 0.55, horizon - 88 * unit, width * 0.6, horizon - 100 * unit, width * 0.7, horizon - 98 * unit)
        context.bezierCurveTo(width * 0.82, horizon - 100 * unit, width * 0.87, horizon - 84 * unit, width * 0.94, horizon)
        context.fill()
    }

    paint(context: CanvasRenderingContext2D, scene: Scene): void {
        this.#glow += (Math.min(1, Math.sqrt(scene.level) * 1.5) - this.#glow) * 0.25
        this.#paintRings(context, scene)
        this.#paintTube(context)
        this.#paintMouth(context, scene)
        DidgeridooCalls.All.forEach((call, index) => this.#paintStone(context, call, scene.pressed.includes(index)))
    }

    #paintRings(context: CanvasRenderingContext2D, {seconds}: Scene): void {
        const {x, y, length, angle} = DidgeridooPainter.#Tube
        if (this.#glow > 0.08 && seconds - this.#lastRing > 0.45) {
            this.#lastRing = seconds
            this.#rings.push({start: seconds, strength: this.#glow})
        }
        while (this.#rings.length > 0 && seconds - this.#rings[0].start > 2.4) {this.#rings.shift()}
        context.save()
        context.translate(x + Math.cos(angle) * length, y + Math.sin(angle) * length)
        context.rotate(angle)
        this.#rings.forEach(({start, strength}) => {
            const age = (seconds - start) / 2.4
            context.strokeStyle = `rgba(255, 214, 150, ${(1 - age) ** 2 * strength * 0.7})`
            context.lineWidth = 5 * (1 - age) + 1
            context.beginPath()
            context.ellipse(age * 150, 0, 14 + age * 46, 46 + age * 190, 0, -Math.PI * 0.42, Math.PI * 0.42)
            context.stroke()
        })
        context.restore()
    }

    #paintTube(context: CanvasRenderingContext2D): void {
        const {x, y, length, angle, thin, wide} = DidgeridooPainter.#Tube
        // wood is never quite straight
        const half = (at: number): number => thin + (wide - thin) * at ** 1.7
        const bend = (at: number): number => Math.sin(at * 5.2) * 7
        const steps = Array.from({length: 41}, (_, index) => index / 40)
        const trace = (from: number, to: number) => {
            const part = steps.map(step => from + (to - from) * step)
            context.beginPath()
            part.forEach(at => context.lineTo(at * length, bend(at) - half(at)))
            part.toReversed().forEach(at => context.lineTo(at * length, bend(at) + half(at)))
            context.closePath()
        }
        context.save()
        context.translate(x, y)
        context.rotate(angle)
        context.shadowColor = `rgba(255, 170, 80, ${this.#glow * 0.8})`
        context.shadowBlur = 34
        const wood = context.createLinearGradient(0, -wide, 0, wide)
        wood.addColorStop(0, "#c98a4e")
        wood.addColorStop(0.35, "#8c4f27")
        wood.addColorStop(1, "#3a1a0e")
        trace(0, 1)
        context.fillStyle = wood
        context.fill()
        context.shadowBlur = 0
        DidgeridooPainter.#Bands.forEach(([at, color], index) => {
            trace(at - 0.022, at + 0.022)
            context.globalAlpha = 0.8
            context.fillStyle = color
            context.fill()
            context.globalAlpha = 0.95
            context.fillStyle = index % 2 === 0 ? "#f7ecd2" : "#e9a03b"
            // rows of dots between the bands
            Array.from({length: 7}, (_, row) => (row - 3) / 3.6).forEach(row => [-0.045, 0.045].forEach(side => {
                context.beginPath()
                context.arc((at + side) * length, bend(at + side) + row * half(at + side), 3.4 * (1 - row * row * 0.45), 0, DidgeridooPainter.#Turn)
                context.fill()
            }))
        })
        context.globalAlpha = 1
        // the dark opening of the bell
        context.fillStyle = "#1b0a08"
        context.strokeStyle = "#d79a58"
        context.lineWidth = 5
        context.beginPath()
        context.ellipse(length, bend(1), 15, wide, 0, 0, DidgeridooPainter.#Turn)
        context.fill()
        context.stroke()
        context.restore()
    }

    #paintMouth(context: CanvasRenderingContext2D, {tongue, open, plays, push}: Scene): void {
        const {x, y, radius} = DidgeridooCalls.Mouth
        context.save()
        context.translate(x, y)
        const glow = this.#glow
        const field = context.createRadialGradient(0, 0, radius * 0.1, 0, 0, radius)
        field.addColorStop(0, `rgba(${120 + 110 * glow}, ${52 + 60 * glow}, 38, 0.96)`)
        field.addColorStop(1, "rgba(44, 15, 22, 0.94)")
        context.fillStyle = field
        context.strokeStyle = `rgba(242, 201, 140, ${0.5 + 0.5 * glow})`
        context.lineWidth = 4 + push * 7
        context.beginPath()
        context.arc(0, 0, radius, 0, DidgeridooPainter.#Turn)
        context.fill()
        context.stroke()
        // dots around it like on the wood
        context.fillStyle = "#f7ecd2"
        Array.from({length: 44}, (_, index) => index / 44 * DidgeridooPainter.#Turn).forEach(angle => {
            context.beginPath()
            context.arc(Math.cos(angle) * (radius - 15), Math.sin(angle) * (radius - 15), 3, 0, DidgeridooPainter.#Turn)
            context.fill()
        })
        // the lips, round for "u" and wide for "i"
        const wide = 34 + 70 * tongue
        const high = 8 + 62 * open * (1 - 0.45 * tongue)
        context.lineWidth = 17
        context.strokeStyle = "#d4694e"
        context.fillStyle = "#1c070b"
        context.beginPath()
        context.ellipse(0, 0, wide, high, 0, 0, DidgeridooPainter.#Turn)
        context.fill()
        context.stroke()
        context.fillStyle = "rgba(255, 240, 214, 0.9)"
        context.font = "24px sans-serif"
        context.textAlign = "center"
        context.textBaseline = "middle"
        context.fillText("u", -radius + 42, 0)
        context.fillText("i", radius - 42, 0)
        context.font = "19px sans-serif"
        context.fillText("Mund zu", 0, -radius + 44)
        context.fillText("Mund offen", 0, radius - 44)
        context.fillStyle = plays ? "#ffd58a" : "#f7ecd2"
        context.shadowColor = "#ffb74a"
        context.shadowBlur = plays ? 26 : 10
        context.beginPath()
        context.arc((tongue - 0.5) * radius / 0.6 * 0.85, (open - 0.5) * radius / 0.6 * 0.85, 14, 0, DidgeridooPainter.#Turn)
        context.fill()
        context.restore()
    }

    #paintStone(context: CanvasRenderingContext2D, {name, x, y}: DidgeridooCalls.Call, pressed: boolean): void {
        const {Radius} = DidgeridooCalls
        context.save()
        context.translate(x, y)
        const stone = context.createRadialGradient(-Radius * 0.3, -Radius * 0.4, 4, 0, 0, Radius)
        stone.addColorStop(0, pressed ? "#ffd58a" : "#b5694a")
        stone.addColorStop(1, pressed ? "#c8652c" : "#5a271f")
        context.fillStyle = stone
        context.strokeStyle = pressed ? "#fff0cc" : "#f2c98c"
        context.lineWidth = 3
        context.beginPath()
        context.arc(0, 0, Radius, 0, DidgeridooPainter.#Turn)
        context.fill()
        context.stroke()
        context.fillStyle = pressed ? "#2a0f10" : "#fff4dc"
        context.font = "19px sans-serif"
        context.textAlign = "center"
        context.textBaseline = "middle"
        context.fillText(name, 0, 1)
        context.restore()
    }
}
