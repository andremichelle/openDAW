import {Func, int} from "@opendaw/lib-std"
import {KlangkreisVoice, KlangkreisVoices} from "./KlangkreisVoices"

type Scene = {
    readonly levels: ArrayLike<number>
    readonly selected: int
    readonly seconds: number
    /** how often a voice was struck by hand */
    readonly struck: Func<int, int>
    readonly sticks: ReadonlyArray<{ readonly voice: int, readonly angle: number }>
}

const Metals: Readonly<Record<KlangkreisVoice["metal"], ReadonlyArray<string>>> = {
    bowl: ["#f0cd86", "#8a5c26", "#d9a950", "#6d451b"],
    gong: ["#d99a55", "#6b3a18", "#b87433", "#532b11"],
    cymbals: ["#f7e6ad", "#a78743", "#e5cb7c", "#86682d"]
}

/** draws the eight from above, their rims tremble and rings spread while they sound */
export class KlangkreisPainter {
    static readonly #RingSeconds = 1.6
    static readonly #Turn = Math.PI * 2

    /** where the surface lies in a box of `width` by `height` */
    static fit(width: number, height: number): { readonly scale: number, readonly x: number, readonly y: number } {
        const {Width, Height} = KlangkreisVoices
        const scale = Math.min(width / Width, height / Height)
        return {scale, x: (width - Width * scale) / 2, y: (height - Height * scale) / 2}
    }

    readonly #levels = KlangkreisVoices.All.map(() => 0)
    readonly #struck = KlangkreisVoices.All.map(() => 0)
    readonly #hits = KlangkreisVoices.All.map(() => Number.NEGATIVE_INFINITY)

    /** whether a ring still spreads */
    isMoving(seconds: number): boolean {return this.#hits.some(hit => seconds - hit < KlangkreisPainter.#RingSeconds)}

    paint(context: CanvasRenderingContext2D, width: number, height: number, scene: Scene): void {
        const {scale, x, y} = KlangkreisPainter.fit(width, height)
        context.clearRect(0, 0, width, height)
        context.save()
        context.translate(x, y)
        context.scale(scale, scale)
        KlangkreisVoices.All.forEach((voice, index) => {
            const level = scene.levels[index]
            const struck = scene.struck(index)
            // a jump of the level is a strike of the sequence
            if (struck !== this.#struck[index] || level > this.#levels[index] * 1.25 + 0.02) {this.#hits[index] = scene.seconds}
            this.#struck[index] = struck
            this.#levels[index] = level
            const glow = Math.min(1, Math.sqrt(level) * 1.5)
            context.save()
            context.translate(voice.x, voice.y)
            this.#paintHalo(context, voice, glow, index === scene.selected)
            if (voice.metal === "cymbals") {
                this.#paintCymbals(context, voice)
            } else {
                this.#paintRound(context, voice, glow, scene.seconds)
            }
            this.#paintRings(context, voice, scene.seconds - this.#hits[index])
            context.fillStyle = voice.metal !== "gong" ? "rgba(255, 236, 200, 0.85)" : "rgba(30, 16, 4, 0.8)"
            context.font = `${voice.radius > 80 ? 15 : 12}px sans-serif`
            context.textAlign = "center"
            context.textBaseline = "middle"
            context.fillText(voice.name, 0, voice.metal === "cymbals" ? voice.radius + 14 : 0)
            context.restore()
        })
        scene.sticks.forEach(({voice, angle}) => {
            const {x, y, radius} = KlangkreisVoices.All[voice]
            context.beginPath()
            context.arc(x + Math.cos(angle) * radius * 0.95, y + Math.sin(angle) * radius * 0.95, 11, 0, KlangkreisPainter.#Turn)
            context.fillStyle = "#7a4a25"
            context.fill()
            context.lineWidth = 3
            context.strokeStyle = "#e9cfa4"
            context.stroke()
        })
        context.restore()
    }

    #paintHalo(context: CanvasRenderingContext2D, {radius}: KlangkreisVoice, glow: number, selected: boolean): void {
        if (glow > 0) {
            const reach = radius + 22
            const halo = context.createRadialGradient(0, 0, radius * 0.9, 0, 0, reach)
            halo.addColorStop(0, `rgba(255, 178, 74, ${glow * 0.75})`)
            halo.addColorStop(1, "rgba(255, 178, 74, 0)")
            context.fillStyle = halo
            context.beginPath()
            context.arc(0, 0, reach, 0, KlangkreisPainter.#Turn)
            context.fill()
        }
        if (selected) {
            context.beginPath()
            context.arc(0, 0, radius + 5, 0, KlangkreisPainter.#Turn)
            context.lineWidth = 2
            context.strokeStyle = "rgba(255, 160, 60, 0.9)"
            context.stroke()
        }
    }

    // a rim that bends in four places, as a rubbed bowl does
    #outline(radius: number, bend: number): Path2D {
        const path = new Path2D()
        const Points = 72
        for (let index = 0; index <= Points; index++) {
            const angle = index / Points * KlangkreisPainter.#Turn
            const reach = radius * (1 + bend * Math.cos(angle * 4))
            path.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach)
        }
        return path
    }

    #paintRound(context: CanvasRenderingContext2D, {radius, metal}: KlangkreisVoice, glow: number, seconds: number): void {
        const bend = glow * 0.014 * Math.sin(seconds * 34)
        context.fillStyle = this.#sheen(context, metal)
        context.fill(this.#outline(radius, bend))
        if (metal === "gong") {
            [0.8, 0.42].forEach(share => {
                context.beginPath()
                context.arc(0, 0, radius * share, 0, KlangkreisPainter.#Turn)
                context.lineWidth = radius * 0.03
                context.strokeStyle = "rgba(40, 18, 4, 0.55)"
                context.stroke()
            })
            const boss = context.createRadialGradient(-radius * 0.1, -radius * 0.12, 0, 0, 0, radius * 0.4)
            boss.addColorStop(0, "#f2bd7c")
            boss.addColorStop(1, "rgba(150, 85, 35, 0.2)")
            context.fillStyle = boss
            context.beginPath()
            context.arc(0, 0, radius * 0.4, 0, KlangkreisPainter.#Turn)
            context.fill()
        } else {
            const inside = context.createRadialGradient(radius * 0.2, radius * 0.25, radius * 0.1, 0, 0, radius * 0.86)
            inside.addColorStop(0, "#8d6330")
            inside.addColorStop(0.65, "#4b2f14")
            inside.addColorStop(1, "#24150a")
            context.fillStyle = inside
            context.fill(this.#outline(radius * 0.86, bend))
        }
    }

    #paintCymbals(context: CanvasRenderingContext2D, {radius, metal}: KlangkreisVoice): void {
        const size = radius * 0.62
        context.beginPath()
        context.moveTo(-radius * 0.3, -radius * 0.38)
        context.quadraticCurveTo(radius * 0.9, -radius * 0.5, radius * 0.3, radius * 0.38)
        context.lineWidth = 3
        context.strokeStyle = "#8c3b2a"
        context.stroke()
        const sheen = this.#sheen(context, metal);
        [-1, 1].forEach(side => {
            context.save()
            context.translate(side * radius * 0.3, side * radius * 0.38)
            context.beginPath()
            context.arc(0, 0, size, 0, KlangkreisPainter.#Turn)
            context.fillStyle = sheen
            context.fill()
            context.lineWidth = 1.5
            context.strokeStyle = "rgba(60, 40, 10, 0.6)"
            context.stroke()
            context.beginPath()
            context.arc(0, 0, size * 0.36, 0, KlangkreisPainter.#Turn)
            context.fillStyle = "rgba(255, 244, 205, 0.55)"
            context.fill()
            context.stroke()
            context.restore()
        })
    }

    // light from two sides on turned metal
    #sheen(context: CanvasRenderingContext2D, metal: KlangkreisVoice["metal"]): CanvasGradient {
        const [light, dark, warm, shade] = Metals[metal]
        const sheen = context.createConicGradient(-Math.PI * 0.75, 0, 0);
        [light, dark, warm, shade, light].forEach((color, index) => sheen.addColorStop(index / 4, color))
        return sheen
    }

    #paintRings(context: CanvasRenderingContext2D, {radius}: KlangkreisVoice, age: number): void {
        const place = age / KlangkreisPainter.#RingSeconds
        if (place >= 1) {return}
        [0, 0.18, 0.36].filter(late => place > late).forEach(late => {
            const spread = (place - late) / (1 - late)
            context.beginPath()
            context.arc(0, 0, radius * 0.86 * spread, 0, KlangkreisPainter.#Turn)
            context.lineWidth = 2
            context.strokeStyle = `rgba(255, 226, 170, ${(1 - spread) * 0.7})`
            context.stroke()
        })
    }
}
