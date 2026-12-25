import {unitValue} from "@opendaw/lib-std"
import {DroneStage} from "../../synth-parts/editor/DroneStage"
import {ObertongesangSky} from "./ObertongesangSky"

type Scene = {
    readonly level: number
    readonly seconds: number
    readonly vowel: unitValue
    readonly open: unitValue
    /** the one that sounds, on its way between two stars as well */
    readonly overtone: number
    /** the one the finger chose */
    readonly chosen: number
    readonly focus: unitValue
}

/** draws the night over the steppe, the stars and the mouth */
export class ObertongesangPainter {
    static readonly #Turn = Math.PI * 2
    static readonly #Dust = Array.from({length: 110}, (_, index) => ({x: (index * 0.6180339) % 1, y: (index * 0.7548776) % 1 * 0.75, size: 0.5 + index % 4 * 0.25}))
    // the hills as heights over the ground from left to right, the far ones first
    static readonly #Hills: ReadonlyArray<readonly [color: string, heights: ReadonlyArray<number>]> = [
        ["#27365f", [0.2, 0.3, 0.22, 0.34, 0.24, 0.31, 0.2, 0.28]], ["#1a2548", [0.12, 0.16, 0.24, 0.13, 0.17, 0.12, 0.23, 0.15]], ["#0e1530", [0.09, 0.05, 0.08, 0.06, 0.1, 0.07, 0.05, 0.1]]
    ]

    #glow: number = 0

    paintSky(context: CanvasRenderingContext2D, width: number, height: number): void {
        const sky = context.createLinearGradient(0, 0, 0, height)
        sky.addColorStop(0, "#080b22")
        sky.addColorStop(0.55, "#1f2a5c")
        sky.addColorStop(0.85, "#5a4a86")
        sky.addColorStop(1, "#8a5f8e")
        context.fillStyle = sky
        context.fillRect(0, 0, width, height)
        const unit = height / DroneStage.Height
        context.fillStyle = "#dfe8ff"
        ObertongesangPainter.#Dust.forEach(({x, y, size}) => {
            context.globalAlpha = 0.6 - y * 0.6
            context.beginPath()
            context.arc(x * width, y * height, Math.max(0.4, size * unit * 1.5), 0, ObertongesangPainter.#Turn)
            context.fill()
        })
        context.globalAlpha = 1
        ObertongesangPainter.#Hills.forEach(([color, heights]) => {
            const [first] = heights
            const step = width / (heights.length - 1)
            context.fillStyle = color
            context.beginPath()
            context.moveTo(0, height)
            context.lineTo(0, height * (1 - first))
            heights.slice(1).forEach((hill, index) => {
                const [from, to] = [height * (1 - heights[index]), height * (1 - hill)]
                context.bezierCurveTo((index + 0.5) * step, from, (index + 0.5) * step, to, (index + 1) * step, to)
            })
            context.lineTo(width, height)
            context.fill()
        })
    }

    paint(context: CanvasRenderingContext2D, scene: Scene): void {
        this.#glow += (Math.min(1, Math.sqrt(scene.level) * 1.7) - this.#glow) * 0.2
        this.#paintBeam(context, scene)
        this.#paintStars(context, scene)
        this.#paintMouth(context, scene)
    }

    // from the mouth to the overtone that sounds
    #paintBeam(context: CanvasRenderingContext2D, {overtone, focus, seconds}: Scene): void {
        const strength = this.#glow * focus
        if (strength < 0.02) {return}
        const {x, y} = ObertongesangSky.placeOf(overtone)
        const {Mouth} = ObertongesangSky
        const beam = context.createLinearGradient(Mouth.x, Mouth.y, x, y)
        beam.addColorStop(0, "rgba(255, 214, 140, 0)")
        beam.addColorStop(1, `rgba(255, 226, 160, ${strength * 0.75})`)
        context.strokeStyle = beam
        context.lineCap = "round"
        const waves = [-1, 0, 1]
        waves.forEach(wave => {
            const sway = Math.sin(seconds * 1.7 + wave * 2.1) * 26
            context.lineWidth = wave === 0 ? 7 : 2.5
            context.beginPath()
            context.moveTo(Mouth.x, Mouth.y - 20)
            context.quadraticCurveTo((Mouth.x + x) / 2 + sway, (Mouth.y + y) / 2 + wave * 22, x, y)
            context.stroke()
        })
    }

    #paintStars(context: CanvasRenderingContext2D, {overtone, chosen, focus, seconds}: Scene): void {
        const {Lowest, Highest, Golden, placeOf} = ObertongesangSky
        context.textAlign = "center"
        context.textBaseline = "middle"
        Array.from({length: Highest - Lowest + 1}, (_, index) => index + Lowest).forEach(number => {
            const {x, y} = placeOf(number)
            const golden = Golden.includes(number)
            const near = Math.max(0, 1 - Math.abs(overtone - number)) * (0.35 + 0.65 * this.#glow * focus)
            const radius = (golden ? 25 : 18) + near * 13 + Math.sin(seconds * 1.3 + number * 1.9) * 1.2
            const color = golden ? "255, 214, 130" : "170, 190, 240"
            const halo = context.createRadialGradient(x, y, radius * 0.4, x, y, radius * 2.3)
            halo.addColorStop(0, `rgba(${color}, ${0.3 + near * 0.6})`)
            halo.addColorStop(1, `rgba(${color}, 0)`)
            context.fillStyle = halo
            context.beginPath()
            context.arc(x, y, radius * 2.3, 0, ObertongesangPainter.#Turn)
            context.fill()
            context.fillStyle = golden ? `rgb(${255}, ${206 + near * 40}, ${120 + near * 90})` : `rgb(${128 + near * 110}, ${146 + near * 90}, ${206 + near * 40})`
            context.beginPath()
            Array.from({length: 16}, (_, index) => index / 16 * ObertongesangPainter.#Turn).forEach((angle, index) => {
                const reach = index % 2 === 0 ? radius : radius * 0.8
                context.lineTo(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach)
            })
            context.fill()
            if (Math.round(chosen) === number) {
                context.strokeStyle = "#ffffff"
                context.lineWidth = 3
                context.beginPath()
                context.arc(x, y, radius + 6, 0, ObertongesangPainter.#Turn)
                context.stroke()
            }
            context.fillStyle = "#1a1c38"
            context.font = `${golden ? 21 : 17}px sans-serif`
            context.fillText(String(number), x, y + 1)
        })
    }

    #paintMouth(context: CanvasRenderingContext2D, {vowel, open, seconds}: Scene): void {
        const {Mouth, Vowels} = ObertongesangSky
        // narrow for "u", widest for "i"
        const wide = 78 + 92 * vowel + 26 * (1 - open)
        const high = 88 * open * (1 - Math.max(0, vowel - 0.5) * 1.05) * (0.72 + 0.56 * Math.min(vowel * 2, 1))
        const shiver = Math.sin(seconds * 38) * this.#glow * 1.4
        context.save()
        context.translate(Mouth.x, Mouth.y)
        const halo = context.createRadialGradient(0, 0, 20, 0, 0, 190)
        halo.addColorStop(0, `rgba(255, 160, 120, ${0.16 + this.#glow * 0.4})`)
        halo.addColorStop(1, "rgba(255, 160, 120, 0)")
        context.fillStyle = halo
        context.save()
        context.scale(1.6, 1)
        context.beginPath()
        context.arc(0, 0, 190, 0, ObertongesangPainter.#Turn)
        context.fill()
        context.restore()
        const [upper, lower] = [high * 0.75 + shiver, high + shiver]
        const lips = context.createLinearGradient(0, -upper - 34, 0, lower + 44)
        lips.addColorStop(0, "#b8485a")
        lips.addColorStop(0.5, "#e07a78")
        lips.addColorStop(1, "#a03850")
        context.fillStyle = lips
        context.beginPath()
        context.moveTo(-wide - 34, 0)
        context.bezierCurveTo(-wide * 0.6, -upper - 22, -wide * 0.3, -upper - 46, 0, -upper - 24)
        context.bezierCurveTo(wide * 0.3, -upper - 46, wide * 0.6, -upper - 22, wide + 34, 0)
        context.bezierCurveTo(wide * 0.65, lower + 46, -wide * 0.65, lower + 46, -wide - 34, 0)
        context.fill()
        const inside = context.createRadialGradient(0, 0, 4, 0, 0, wide)
        inside.addColorStop(0, `rgb(${50 + 205 * this.#glow}, ${20 + 150 * this.#glow}, ${34 + 60 * this.#glow})`)
        inside.addColorStop(1, "#22081a")
        context.fillStyle = inside
        context.beginPath()
        context.moveTo(-wide, 0)
        context.bezierCurveTo(-wide * 0.5, -upper * 1.25 - 2, wide * 0.5, -upper * 1.25 - 2, wide, 0)
        context.bezierCurveTo(wide * 0.5, lower * 1.25 + 2, -wide * 0.5, lower * 1.25 + 2, -wide, 0)
        context.fill()
        context.textAlign = "center"
        context.textBaseline = "middle"
        Vowels.forEach((name, index) => {
            const at = index / (Vowels.length - 1)
            const near = Math.max(0, 1 - Math.abs(vowel - at) * 4) * (open > 0.12 ? 1 : 0)
            context.fillStyle = `rgba(255, 240, 220, ${0.5 + near * 0.5})`
            context.font = `${26 + near * 12}px sans-serif`
            context.fillText(name, (at - 0.5) * Mouth.width * 2, 172)
        })
        context.fillStyle = `rgba(255, 240, 220, ${open > 0.12 ? 0.55 : 1})`
        context.font = "20px sans-serif"
        context.fillText("mmh", 0, -138)
        context.restore()
    }
}
