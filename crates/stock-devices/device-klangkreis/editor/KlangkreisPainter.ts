import {Func, int, isDefined, Optional} from "@opendaw/lib-std"
import {KlangkreisScenery} from "./KlangkreisScenery"
import {KlangkreisVoice, KlangkreisVoices} from "./KlangkreisVoices"

type Scene = {
    readonly levels: ArrayLike<number>
    /** how fast each is rubbed, by a finger or its own stick */
    readonly speeds: ArrayLike<number>
    /** whether a stick lies on it */
    readonly sings: Func<int, boolean>
    readonly selected: int
    /** the frequency of each as text */
    readonly hertz: Func<int, string>
    readonly seconds: number
    /** how often a voice was struck by hand */
    readonly struck: Func<int, int>
    /** the angle of the finger on a rim */
    readonly finger: Func<int, Optional<number>>
}

type Metal = "bowl" | "gong" | "cymbals"

const Metals: Readonly<Record<Metal, ReadonlyArray<string>>> = {
    bowl: ["#f0cd86", "#8a5c26", "#d9a950", "#6d451b"],
    gong: ["#d99a55", "#6b3a18", "#b87433", "#532b11"],
    cymbals: ["#f7e6ad", "#a78743", "#e5cb7c", "#86682d"]
}

/** draws the lake: all on the water, the waves they make and the sticks on their rims */
export class KlangkreisPainter {
    static readonly #WaveSeconds = 3.2
    static readonly #Turn = Math.PI * 2

    /** where the surface lies in a box of `width` by `height` */
    static fit(width: number, height: number): { readonly scale: number, readonly x: number, readonly y: number } {
        const {Width, Height} = KlangkreisVoices
        const scale = Math.min(width / Width, height / Height)
        return {scale, x: (width - Width * scale) / 2, y: (height - Height * scale) / 2}
    }

    // the water shows between its parts
    static #isOpen(look: KlangkreisVoice["look"]): boolean {
        return look === "cymbals" || look === "rain" || look === "chimes" || look === "strings"
    }

    readonly #levels = KlangkreisVoices.All.map(() => 0)
    readonly #struck = KlangkreisVoices.All.map(() => 0)
    readonly #waves: Array<{ readonly voice: int, readonly start: number, readonly strength: number }> = []
    // where the sticks are
    readonly #angles = KlangkreisVoices.All.map((_, index) => index * 1.7)
    readonly #scenery = new KlangkreisScenery()
    #last: number = 0

    paint(context: CanvasRenderingContext2D, width: number, height: number, scene: Scene): void {
        const {scale, x, y} = KlangkreisPainter.fit(width, height)
        const seconds = Math.min(0.1, scene.seconds - this.#last)
        this.#last = scene.seconds
        this.#observe(scene)
        context.clearRect(0, 0, width, height)
        context.save()
        context.translate(x, y)
        context.scale(scale, scale)
        this.#paintWaves(context, scene.seconds)
        KlangkreisVoices.All.forEach((voice, index) => {
            const glow = Math.min(1, Math.sqrt(scene.levels[index]) * 1.5)
            context.save()
            // it bobs on the water
            const lift = Math.sin(scene.seconds * 0.7 + index * 1.9) * 1.6
            context.translate(voice.x, voice.y + lift)
            this.#paintHalo(context, voice, glow, index === scene.selected)
            if (voice.look === "cymbals") {
                this.#paintCymbals(context, voice.radius)
            } else if (voice.look === "bowl" || voice.look === "gong") {
                this.#paintRound(context, voice.radius, voice.look, glow, scene.seconds)
            } else {
                this.#scenery.paint(context, voice.look, voice.radius, {glow, speed: scene.speeds[index], seconds: scene.seconds})
            }
            this.#paintStick(context, voice, index, scene, seconds)
            const dark = voice.look === "gong" || voice.look === "crystal" || voice.look === "drum"
            const below = KlangkreisPainter.#isOpen(voice.look)
            context.fillStyle = dark ? "rgba(30, 16, 4, 0.8)" : "rgba(255, 236, 200, 0.85)"
            context.font = `${voice.radius > 90 ? 16 : 13}px sans-serif`
            context.textAlign = "center"
            context.textBaseline = "middle"
            const hertz = scene.hertz(index)
            const top = voice.look === "strings" ? voice.radius * 0.68 : below ? voice.radius + 14 : hertz === "" ? 0 : -9
            if (voice.look === "ocean") {
                context.shadowColor = "#0a2a48"
                context.shadowBlur = 8
            }
            context.fillText(voice.name, 0, top)
            context.globalAlpha = 0.75
            context.fillText(hertz, 0, top + (below ? 16 : 20))
            context.restore()
        })
        context.restore()
    }

    // a hit by hand or a jump of the level makes a wave
    #observe({levels, seconds, struck}: Scene): void {
        KlangkreisVoices.All.forEach((_, voice) => {
            const level = levels[voice]
            const rise = level - this.#levels[voice]
            const hits = struck(voice)
            if (hits !== this.#struck[voice] || (rise > 0.004 && level > this.#levels[voice] * 1.2)) {
                const strength = hits !== this.#struck[voice] ? 0.8 : Math.min(1, 0.15 + rise * 3)
                this.#waves.push({voice, start: seconds, strength})
            }
            this.#struck[voice] = hits
            this.#levels[voice] = level
        })
        while (this.#waves.length > 48 || (this.#waves.length > 0 && seconds - this.#waves[0].start > KlangkreisPainter.#WaveSeconds)) {
            this.#waves.shift()
        }
    }

    // they reach the others just when these answer
    #paintWaves(context: CanvasRenderingContext2D, seconds: number): void {
        this.#waves.forEach(({voice, start, strength}) => {
            const {x, y, radius, color} = KlangkreisVoices.All[voice]
            const age = seconds - start
            const fade = (1 - age / KlangkreisPainter.#WaveSeconds) ** 2 * strength;
            [0, 16, 32].forEach((behind, index) => {
                const reach = age * KlangkreisVoices.WaveSpeed - behind
                if (reach < radius * 0.9 || fade <= 0) {return}
                context.beginPath()
                context.arc(x, y, reach, 0, KlangkreisPainter.#Turn)
                context.lineWidth = 2.5 - index * 0.6
                context.strokeStyle = `rgba(${color}, ${fade * (0.55 - index * 0.14)})`
                context.stroke()
            })
        })
    }

    // it pulls a light behind it, the longer the faster it goes
    #paintStick(context: CanvasRenderingContext2D, {radius, color}: KlangkreisVoice, voice: int, {speeds, sings, finger}: Scene, seconds: number): void {
        const touched = finger(voice)
        const speed = speeds[voice]
        if (isDefined(touched)) {
            this.#angles[voice] = touched
        } else if (sings(voice)) {
            this.#angles[voice] += speed * 0.55 * KlangkreisPainter.#Turn * seconds
        } else {
            return
        }
        const angle = this.#angles[voice]
        const reach = radius * 0.94
        if (speed > 0.02) {
            const length = speed * 2.4
            const light = context.createConicGradient(angle - length, 0, 0)
            light.addColorStop(0, `rgba(${color}, 0)`)
            light.addColorStop(length / KlangkreisPainter.#Turn, `rgba(${color}, 0.9)`)
            context.beginPath()
            context.arc(0, 0, reach, angle - length, angle)
            context.lineWidth = Math.max(4, radius * 0.1)
            context.strokeStyle = light
            context.stroke()
        }
        context.beginPath()
        context.arc(Math.cos(angle) * reach, Math.sin(angle) * reach, Math.max(8, radius * 0.1), 0, KlangkreisPainter.#Turn)
        context.fillStyle = speed > 0.02 ? "#fff6df" : "#8b7a62"
        context.fill()
        context.lineWidth = 3
        context.strokeStyle = `rgba(${color}, 0.95)`
        context.stroke()
    }

    #paintHalo(context: CanvasRenderingContext2D, {radius, color, look}: KlangkreisVoice, glow: number, selected: boolean): void {
        if (glow > 0) {
            const reach = radius + 22
            const open = KlangkreisPainter.#isOpen(look)
            const halo = context.createRadialGradient(0, 0, open ? 0 : radius * 0.9, 0, 0, reach)
            halo.addColorStop(0, `rgba(255, 178, 74, ${glow * (open ? 0.45 : 0.75)})`)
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
            context.strokeStyle = `rgba(${color}, 0.95)`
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

    #paintRound(context: CanvasRenderingContext2D, radius: number, metal: Metal, glow: number, seconds: number): void {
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

    #paintCymbals(context: CanvasRenderingContext2D, radius: number): void {
        const size = radius * 0.62
        context.beginPath()
        context.moveTo(-radius * 0.3, -radius * 0.38)
        context.quadraticCurveTo(radius * 0.9, -radius * 0.5, radius * 0.3, radius * 0.38)
        context.lineWidth = 3
        context.strokeStyle = "#8c3b2a"
        context.stroke()
        const sheen = this.#sheen(context, "cymbals");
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
    #sheen(context: CanvasRenderingContext2D, metal: Metal): CanvasGradient {
        const [light, dark, warm, shade] = Metals[metal]
        const sheen = context.createConicGradient(-Math.PI * 0.75, 0, 0);
        [light, dark, warm, shade, light].forEach((color, index) => sheen.addColorStop(index / 4, color))
        return sheen
    }
}
