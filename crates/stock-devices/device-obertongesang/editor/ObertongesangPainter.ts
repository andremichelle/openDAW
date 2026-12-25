import {int, unitValue} from "@opendaw/lib-std"
import {DronePads, StageBox} from "../../synth-parts/editor/DronePads"
import {ObertongesangField} from "./ObertongesangField"

type Scene = {
    readonly level: number
    readonly seconds: number
    /** the one that sounds, on its way between two as well */
    readonly overtone: number
    /** the one the finger chose */
    readonly chosen: number
    readonly focus: unitValue
    /** of the deep tone */
    readonly hertz: number
    /** the voice that is chosen or -1 */
    readonly voice: int
}

/** draws the voices and the overtones as pillars of light over the steppe */
export class ObertongesangPainter {
    static readonly #Notes = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
    static readonly #Look: DronePads.Look = {rest: "#1d2749", lit: "#ffcf7d", text: "#dbe6fb", litText: "#1a1c38"}

    readonly #layout: ObertongesangField.Layout
    #glow: number = 0

    constructor(layout: ObertongesangField.Layout) {this.#layout = layout}

    paint(context: CanvasRenderingContext2D, scene: Scene): void {
        this.#glow += (Math.min(1, Math.sqrt(scene.level) * 1.7) - this.#glow) * 0.2
        const {voices, field} = this.#layout
        if (voices.length > 0) {
            DronePads.headline(context, "1  Stimme wählen", 0)
            DronePads.headline(context, "2  Obertöne spielen: streichen für die Melodie, nach oben wird der Pfiff klarer", field.x)
        }
        voices.forEach((box, index) => {
            const {name, hint} = ObertongesangField.Voices[index]
            DronePads.paint(context, box, ObertongesangPainter.#Look, scene.voice === index, name, hint)
        })
        context.save()
        context.beginPath()
        context.roundRect(field.x, field.y, field.width, field.height, 14)
        context.clip()
        this.#paintSteppe(context, field)
        this.#paintPillars(context, field, scene)
        this.#paintLight(context, field, scene)
        context.restore()
    }

    #paintSteppe(context: CanvasRenderingContext2D, {x, y, width, height}: StageBox): void {
        const sky = context.createLinearGradient(0, y, 0, y + height)
        sky.addColorStop(0, "#0b1030")
        sky.addColorStop(0.7, "#2b3470")
        sky.addColorStop(1, "#6a5590")
        context.fillStyle = sky
        context.fillRect(x, y, width, height)
        context.fillStyle = "#121a3a"
        context.beginPath()
        context.moveTo(x, y + height)
        Array.from({length: 41}, (_, index) => index / 40).forEach(at =>
            context.lineTo(x + at * width, y + height - 78 - 14 * Math.sin(at * 9) - 9 * Math.sin(at * 23 + 1)))
        context.lineTo(x + width, y + height)
        context.fill()
    }

    #paintPillars(context: CanvasRenderingContext2D, field: StageBox, {overtone, chosen, focus, hertz}: Scene): void {
        const {Lowest, Highest, Golden, columnOf, heightOf} = ObertongesangField
        const column = field.width / (Highest - Lowest + 1)
        const [floor, ceiling] = [heightOf(field, 0), heightOf(field, 1)]
        const large = this.#layout.voices.length > 0
        context.textAlign = "center"
        context.textBaseline = "middle"
        Array.from({length: Highest - Lowest + 1}, (_, index) => index + Lowest).forEach(number => {
            const middle = columnOf(field, number)
            const golden = Golden.includes(number)
            const color = golden ? "255, 207, 125" : "150, 170, 230"
            const near = Math.max(0, 1 - Math.abs(overtone - number)) * this.#glow
            context.fillStyle = `rgba(${color}, ${golden ? 0.16 : 0.08})`
            context.beginPath()
            context.roundRect(middle - column * 0.4, ceiling, column * 0.8, floor - ceiling, 10)
            context.fill()
            if (near > 0.01) {
                const top = heightOf(field, focus)
                const light = context.createLinearGradient(0, top, 0, floor)
                light.addColorStop(0, `rgba(${color}, ${near * 0.95})`)
                light.addColorStop(1, `rgba(${color}, ${near * 0.15})`)
                context.fillStyle = light
                context.beginPath()
                context.roundRect(middle - column * 0.4, top, column * 0.8, floor - top, 10)
                context.fill()
            }
            const taken = Math.round(chosen) === number
            context.fillStyle = taken ? "#ffffff" : `rgb(${color})`
            context.font = `${taken ? "bold " : ""}24px sans-serif`
            context.fillText(String(number), middle, floor + (large ? 20 : 30))
            if (!large) {return}
            context.globalAlpha = 0.85
            context.font = "17px sans-serif"
            context.fillText(ObertongesangPainter.#noteOf(hertz * number), middle, floor + 45)
            context.globalAlpha = 1
        })
    }

    // the place the finger left
    #paintLight(context: CanvasRenderingContext2D, field: StageBox, {chosen, focus, seconds}: Scene): void {
        const {columnOf, heightOf} = ObertongesangField
        context.fillStyle = "#ffffff"
        context.shadowColor = "#ffcf7d"
        context.shadowBlur = 12 + 26 * this.#glow
        context.beginPath()
        context.arc(columnOf(field, chosen), heightOf(field, focus), 13 + Math.sin(seconds * 6) * this.#glow * 1.5, 0, Math.PI * 2)
        context.fill()
        context.shadowBlur = 0
    }

    static #noteOf(hertz: number): string {
        const key = Math.round(69 + 12 * Math.log2(hertz / 440))
        return `${ObertongesangPainter.#Notes[key % 12]}${Math.floor(key / 12) - 1}`
    }
}
