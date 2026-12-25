import {KlangkreisVoice} from "./KlangkreisVoices"

type Look = Exclude<KlangkreisVoice["look"], "bowl" | "gong" | "cymbals">
type State = { readonly glow: number, readonly speed: number, readonly seconds: number }

/** draws what is not of metal around its own centre */
export class KlangkreisScenery {
    static readonly #Turn = Math.PI * 2

    readonly #beads = Array.from({length: 46}, (_, index) => ({
        // evenly over a disc
        reach: Math.sqrt((index + 0.5) / 46), angle: index * 2.39996, own: (index * 0.618) % 1
    }))
    // it lies still until something moves it
    #tilt: number = 0
    #rolled: number = 0
    #last: number = 0

    paint(context: CanvasRenderingContext2D, look: Look, radius: number, state: State): void {
        switch (look) {
            case "crystal": return this.#paintCrystal(context, radius, state)
            case "strings": return this.#paintStrings(context, radius, state)
            case "rain": return this.#paintRain(context, radius, state)
            case "ocean": return this.#paintOcean(context, radius, state)
            case "chimes": return this.#paintChimes(context, radius, state)
            case "drum": return this.#paintDrum(context, radius, state)
        }
    }

    #disc(context: CanvasRenderingContext2D, radius: number, fill: string | CanvasGradient): void {
        context.beginPath()
        context.arc(0, 0, radius, 0, KlangkreisScenery.#Turn)
        context.fillStyle = fill
        context.fill()
    }

    #paintCrystal(context: CanvasRenderingContext2D, radius: number, {glow}: State): void {
        const glass = context.createRadialGradient(-radius * 0.3, -radius * 0.35, 0, 0, 0, radius)
        glass.addColorStop(0, "#ffffff")
        glass.addColorStop(0.6, "#d3e4f4")
        glass.addColorStop(1, "#93b0cd")
        this.#disc(context, radius, glass)
        const inside = context.createRadialGradient(radius * 0.2, radius * 0.25, 0, 0, 0, radius * 0.86)
        inside.addColorStop(0, `rgba(255, 255, 255, ${0.75 + glow * 0.25})`)
        inside.addColorStop(1, "#a9c3dc")
        this.#disc(context, radius * 0.86, inside)
    }

    #paintStrings(context: CanvasRenderingContext2D, radius: number, {glow, seconds}: State): void {
        const [width, height] = [radius * 1.8, radius * 0.92]
        const wood = context.createLinearGradient(0, -height / 2, 0, height / 2);
        ["#c98d4f", "#8f5a2a", "#6f421c"].forEach((color, index) => wood.addColorStop(index / 2, color))
        context.beginPath()
        context.roundRect(-width / 2, -height / 2, width, height, 9)
        context.fillStyle = wood
        context.fill()
        context.beginPath()
        context.arc(0, 0, height * 0.24, 0, KlangkreisScenery.#Turn)
        context.fillStyle = "#2c170a"
        context.fill()
        const Strings = 9
        const end = width * 0.43
        for (let index = 0; index < Strings; index++) {
            const y = (index / (Strings - 1) - 0.5) * height * 0.74
            const bend = glow * 5 * Math.sin(seconds * 31 + index * 2.1)
            context.beginPath()
            context.moveTo(-end, y)
            context.quadraticCurveTo(0, y + bend, end, y)
            context.lineWidth = 1
            context.strokeStyle = `rgba(255, 238, 205, ${0.6 + glow * 0.4})`
            context.stroke()
        }
        context.fillStyle = "#3d210d";
        [-end, end].forEach(x => context.fillRect(x - 2, -height * 0.43, 4, height * 0.86))
    }

    // the faster it goes, the steeper it stands
    #paintRain(context: CanvasRenderingContext2D, radius: number, {speed, glow, seconds}: State): void {
        const passed = Math.min(0.1, Math.max(0, seconds - this.#last))
        this.#last = seconds
        const moving = Math.max(speed, Math.min(1, glow * 1.2))
        this.#tilt += (moving - this.#tilt) * Math.min(1, passed * 3)
        this.#rolled += passed * moving * 1.4
        const [length, width] = [radius * 1.72, radius * 0.4]
        context.save()
        context.rotate(-0.45 - this.#tilt * 0.6)
        const bamboo = context.createLinearGradient(0, -width / 2, 0, width / 2);
        ["#e2c98a", "#c09a52", "#7d5c28"].forEach((color, index) => bamboo.addColorStop(index / 2, color))
        context.beginPath()
        context.roundRect(-length / 2, -width / 2, length, width, width * 0.35)
        context.fillStyle = bamboo
        context.fill()
        context.save()
        context.clip()
        ;["#2f7d68", "#c8553d"].forEach((color, index) => [-1, 1].forEach(side => {
            context.fillStyle = color
            context.fillRect(side * length * (0.4 - index * 0.055) - 3, -width / 2, 6, width)
        }))
        if (moving > 0.02) {
            this.#beads.slice(0, 26).forEach(({own, angle}) => {
                const place = 1 - (own + this.#rolled * (0.7 + own * 0.6)) % 1 * 2
                context.beginPath()
                context.arc(place * length * 0.34, Math.sin(angle * 3) * width * 0.34, 1.8, 0, KlangkreisScenery.#Turn)
                context.fillStyle = `rgba(255, 250, 225, ${Math.min(0.95, moving * 1.6)})`
                context.fill()
            })
        }
        context.restore()
        context.restore()
    }

    // the beads lie at the rim and roll as the waves do
    #paintOcean(context: CanvasRenderingContext2D, radius: number, {glow, seconds}: State): void {
        this.#disc(context, radius, "#7b5230")
        const water = context.createRadialGradient(-radius * 0.25, -radius * 0.3, 0, 0, 0, radius * 0.92)
        water.addColorStop(0, "#4fb0d8")
        water.addColorStop(1, "#134a78")
        this.#disc(context, radius * 0.9, water)
        const [x, y] = [Math.cos(seconds * 0.86), Math.sin(seconds * 0.86)]
        this.#beads.forEach(({reach, angle}) => {
            const slide = 0.18 + glow * 0.42
            const [left, top] = [reach * Math.cos(angle) * 0.7 + x * slide, reach * Math.sin(angle) * 0.7 + y * slide]
            const far = Math.max(1, Math.hypot(left, top))
            context.beginPath()
            context.arc(left / far * radius * 0.84, top / far * radius * 0.84, 2, 0, KlangkreisScenery.#Turn)
            context.fillStyle = `rgba(226, 240, 250, ${0.45 + glow * 0.45})`
            context.fill()
        })
    }

    #paintChimes(context: CanvasRenderingContext2D, radius: number, {glow, seconds}: State): void {
        const Tubes = 7
        const top = -radius * 0.62
        for (let index = 0; index < Tubes; index++) {
            const x = (index / (Tubes - 1) - 0.5) * radius * 1.25
            const length = radius * (1.4 - Math.abs(index - 2) * 0.13)
            context.save()
            context.translate(x, top)
            context.rotate(Math.sin(seconds * (1.3 + index * 0.17) + index) * (0.015 + glow * 0.11))
            const tube = context.createLinearGradient(-4, 0, 4, 0);
            ["#fff4cf", "#cfa653", "#83602a"].forEach((color, stop) => tube.addColorStop(stop / 2, color))
            context.fillStyle = "rgba(240, 225, 190, 0.6)"
            context.fillRect(-0.5, 0, 1, 8)
            context.beginPath()
            context.roundRect(-3.5, 8, 7, length - 8, 3)
            context.fillStyle = tube
            context.fill()
            context.restore()
        }
        context.beginPath()
        context.roundRect(-radius * 0.74, top - 9, radius * 1.48, 11, 5)
        context.fillStyle = "#8a5a2c"
        context.fill()
    }

    #paintDrum(context: CanvasRenderingContext2D, radius: number, {glow}: State): void {
        this.#disc(context, radius, "#5c3417")
        const skin = context.createRadialGradient(-radius * 0.2, -radius * 0.25, 0, 0, 0, radius * 0.9)
        skin.addColorStop(0, "#f3dcb4")
        skin.addColorStop(1, "#c08f58")
        this.#disc(context, radius * 0.9, skin);
        [0.78, 0.7].forEach((share, index) => {
            context.beginPath()
            context.arc(0, 0, radius * share * (1 + glow * 0.05), 0, KlangkreisScenery.#Turn)
            context.lineWidth = 2 - index
            context.strokeStyle = "rgba(125, 45, 22, 0.75)"
            context.stroke()
        })
        for (let index = 0; index < 12; index++) {
            const angle = index / 12 * KlangkreisScenery.#Turn
            context.beginPath()
            context.arc(Math.cos(angle) * radius * 0.6, Math.sin(angle) * radius * 0.6, 2.4 + glow * 2, 0, KlangkreisScenery.#Turn)
            context.fillStyle = "rgba(125, 45, 22, 0.75)"
            context.fill()
        }
    }
}
