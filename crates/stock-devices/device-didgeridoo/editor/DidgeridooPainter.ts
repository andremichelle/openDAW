import {int, unitValue} from "@opendaw/lib-std"
import {DronePads, StageBox} from "../../synth-parts/editor/DronePads"
import {DidgeridooField} from "./DidgeridooField"

type Scene = {
    readonly level: number
    readonly plays: boolean
    readonly pressed: ReadonlyArray<int>
    readonly rhythm: int
    readonly speed: int
    /** where the finger left the mouth */
    readonly chosen: readonly [tongue: unitValue, open: unitValue]
    /** where the rhythm has it now */
    readonly tongue: unitValue
    /** the accent of the rhythm */
    readonly push: unitValue
}

/** draws the rhythms, the mouth and the calls, the frame of the mouth is painted like the tube */
export class DidgeridooPainter {
    static readonly #Turn = Math.PI * 2
    static readonly #Look: DronePads.Look = {rest: "#4a2420", lit: "#ffc46b", text: "#fbe9d0", litText: "#2a0f10"}
    static readonly #Bands: ReadonlyArray<string> = ["#c8452c", "#e9a03b", "#f2e3c2"]

    readonly #layout: DidgeridooField.Layout
    #glow: number = 0

    constructor(layout: DidgeridooField.Layout) {this.#layout = layout}

    paint(context: CanvasRenderingContext2D, scene: Scene): void {
        this.#glow += (Math.min(1, Math.sqrt(scene.level) * 1.5) - this.#glow) * 0.25
        const {rhythms, speed, mouth, calls} = this.#layout
        const {Calls, Rhythms, Speeds} = DidgeridooField
        const look = DidgeridooPainter.#Look
        if (rhythms.length > 0) {
            DronePads.headline(context, "1  Rhythmus wählen", 0)
            DronePads.headline(context, "2  Mund formen: im Feld herumfahren", mouth.x)
            DronePads.headline(context, "3  Rufen: gedrückt halten", calls[0].x)
        }
        rhythms.forEach((box, index) => DronePads.paint(context, box, look, scene.rhythm === index, Rhythms[index]))
        speed.forEach((box, index) => {
            if (index !== 1) {return DronePads.paint(context, box, look, false, index === 0 ? "−" : "+")}
            context.fillStyle = "#fbe9d0"
            context.font = "17px sans-serif"
            context.textAlign = "center"
            context.textBaseline = "middle"
            context.fillText("Tempo", box.x + box.width / 2, box.y + 18)
            context.fillText(Speeds[scene.speed], box.x + box.width / 2, box.y + 44)
        })
        calls.forEach((box, index) => DronePads.paint(context, box, look, scene.pressed.includes(index), Calls[index]))
        this.#paintMouth(context, mouth, scene)
    }

    #paintMouth(context: CanvasRenderingContext2D, box: StageBox, {chosen: [tongue, open], tongue: now, plays, push}: Scene): void {
        const {x, y, width, height} = box
        const glow = this.#glow
        const [centerX, centerY] = [x + width / 2, y + height / 2]
        context.save()
        context.beginPath()
        context.roundRect(x, y, width, height, 14)
        context.clip()
        const field = context.createRadialGradient(centerX, centerY, 10, centerX, centerY, width * 0.6)
        field.addColorStop(0, `rgb(${110 + 110 * glow}, ${48 + 60 * glow}, 38)`)
        field.addColorStop(1, "#32131a")
        context.fillStyle = field
        context.fillRect(x, y, width, height)
        this.#paintBands(context, box, push)
        // round for "u" and wide for "i", it moves with the rhythm
        const unit = height / 520
        const wide = (70 + 130 * now) * unit
        const high = (14 + 120 * open * (1 - 0.45 * now)) * unit
        context.lineWidth = 30 * unit
        context.strokeStyle = "#d4694e"
        context.fillStyle = "#1c070b"
        context.beginPath()
        context.ellipse(centerX, centerY, wide, high, 0, 0, DidgeridooPainter.#Turn)
        context.fill()
        context.stroke()
        context.fillStyle = "#fff0d6"
        context.textAlign = "center"
        context.textBaseline = "middle"
        context.font = "20px sans-serif"
        context.fillText("Mund fast zu", centerX, y + 36)
        context.fillText("Mund weit offen", centerX, y + height - 36)
        context.font = "bold 26px sans-serif"
        context.fillText("u", x + 40, centerY)
        context.fillText("i", x + width - 40, centerY)
        const finger = DidgeridooField.placeOf(box, tongue, open)
        context.fillStyle = plays ? "#ffd58a" : "#f7ecd2"
        context.shadowColor = "#ffb74a"
        context.shadowBlur = plays ? 26 : 10
        context.beginPath()
        context.arc(finger.x, finger.y, 15, 0, DidgeridooPainter.#Turn)
        context.fill()
        context.restore()
    }

    // they light up with the accents
    #paintBands(context: CanvasRenderingContext2D, {x, y, width, height}: StageBox, push: unitValue): void {
        const count = Math.round(width / 47)
        const step = width / count
        Array.from({length: count}, (_, index) => index).forEach(index => {
            context.globalAlpha = 0.55 + 0.45 * Math.max(push, this.#glow * 0.4)
            context.fillStyle = DidgeridooPainter.#Bands[index % 3];
            [y, y + height - 12].forEach(edge => context.fillRect(x + index * step + 3, edge, step - 6, 12))
        })
        context.globalAlpha = 1
    }
}
