import {int, unitValue} from "@opendaw/lib-std"
import {DronePads} from "../../synth-parts/editor/DronePads"
import {NamedFrequencies} from "../../synth-parts/editor/NamedFrequencies"
import {HandpanField, Oval} from "./HandpanField"
import {HandpanScales} from "./HandpanScales"

type Scene = {
    readonly seconds: number
    readonly kind: int
    readonly scale: int
    /** of the lowest tone */
    readonly hertz: number
    /** how loud each field rings */
    readonly levels: ReadonlyArray<number>
}

type Wave = { readonly field: int, readonly start: number, readonly strength: unitValue }

/** draws the steel and the light of the fields that ring */
export class HandpanPainter {
    static readonly #Turn = Math.PI * 2
    static readonly #WaveSeconds = 1.6
    static readonly #Look: DronePads.Look = {rest: "#22304a", lit: "#ffd08a", text: "#dbe6fb", litText: "#1b1a26"}
    // the light and the shade of the steel of both
    static readonly #Steel: ReadonlyArray<readonly [string, string, string]> = [["#8d7f86", "#4d4552", "#1f1c28"], ["#5d9a98", "#2b5c62", "#12282f"]]

    readonly #layout: HandpanField.Layout
    readonly #last: Array<number> = new Array<number>(HandpanField.Count).fill(0)
    readonly #waves: Array<Wave> = []

    constructor(layout: HandpanField.Layout) {this.#layout = layout}

    paint(context: CanvasRenderingContext2D, scene: Scene): void {
        const {kinds, scales, body} = this.#layout
        const look = HandpanPainter.#Look
        const large = scales.length > 0
        if (large) {
            DronePads.headline(context, "1  Instrument wählen", 0)
            DronePads.headline(context, "2  Stimmung wählen", 0, scales[0].y - DronePads.Head)
            DronePads.headline(context, "3  Spielen: antippen oder darüberstreichen", 256)
        }
        this.#listen(scene)
        this.#paintBody(context, body, scene.kind)
        this.#paintWaves(context, body, scene.seconds)
        scene.levels.forEach((level, field) => this.#paintField(context, HandpanField.fieldOf(body, field), Math.min(1, Math.sqrt(level) * 1.5), scene,
            NamedFrequencies.noteOf(scene.hertz * HandpanScales.ratioOf(scene.scale, field)), large))
        kinds.forEach((box, index) => DronePads.paint(context, box, look, scene.kind === index, large ? ["Handpan", "Zungentrommel"][index] : ["Pan", "Zunge"][index]))
        scales.forEach((box, index) => DronePads.paint(context, box, look, scene.scale === index, HandpanScales.All[index].name, HandpanScales.All[index].hint))
    }

    // a field that got louder was struck
    #listen({levels, seconds}: Scene): void {
        levels.forEach((level, field) => {
            const more = level - this.#last[field]
            this.#last[field] = level
            const recent = this.#waves.some(wave => wave.field === field && seconds - wave.start < 0.12)
            if (more > 0.03 && !recent) {this.#waves.push({field, start: seconds, strength: Math.min(1, Math.sqrt(level) * 1.4)})}
        })
        while (this.#waves.length > 0 && seconds - this.#waves[0].start > HandpanPainter.#WaveSeconds) {this.#waves.shift()}
    }

    #oval(context: CanvasRenderingContext2D, {x, y, radiusX, radiusY}: Oval, scale: number): void {
        context.beginPath()
        context.ellipse(x, y, radiusX * scale, radiusY * scale, 0, 0, HandpanPainter.#Turn)
    }

    #paintBody(context: CanvasRenderingContext2D, body: Oval, kind: int): void {
        const [light, middle, dark] = HandpanPainter.#Steel[kind]
        const {x, y, radiusX, radiusY} = body
        context.save()
        // a round light on an oval body
        context.translate(x, y)
        context.scale(1, radiusY / radiusX)
        const steel = context.createRadialGradient(-radiusX * 0.25, -radiusX * 0.4, radiusX * 0.05, 0, 0, radiusX)
        steel.addColorStop(0, light)
        steel.addColorStop(0.55, middle)
        steel.addColorStop(1, dark)
        context.fillStyle = steel
        context.beginPath()
        context.arc(0, 0, radiusX, 0, HandpanPainter.#Turn)
        context.fill()
        context.restore()
        context.strokeStyle = "rgba(255, 255, 255, 0.22)"
        context.lineWidth = 3
        this.#oval(context, body, 0.985)
        context.stroke()
    }

    // they run over the steel and end at its rim
    #paintWaves(context: CanvasRenderingContext2D, body: Oval, seconds: number): void {
        context.save()
        this.#oval(context, body, 0.98)
        context.clip()
        this.#waves.forEach(({field, start, strength}) => {
            const age = (seconds - start) / HandpanPainter.#WaveSeconds
            context.strokeStyle = `rgba(255, 224, 170, ${(1 - age) ** 2 * strength * 0.6})`
            context.lineWidth = 2 + 4 * (1 - age)
            this.#oval(context, HandpanField.fieldOf(body, field), 1 + age * 3)
            context.stroke()
        })
        context.restore()
    }

    #paintField(context: CanvasRenderingContext2D, oval: Oval, glow: unitValue, {kind}: Scene, note: string, large: boolean): void {
        const {x, y, radiusX, radiusY} = oval
        context.save()
        context.translate(x, y)
        context.scale(1, radiusY / radiusX)
        const dent = context.createRadialGradient(0, -radiusX * 0.3, radiusX * 0.1, 0, 0, radiusX)
        const mix = (rest: number, lit: number): number => Math.round(rest + (lit - rest) * glow)
        const [red, green, blue] = kind === 0 ? [52, 46, 58] : [24, 62, 70]
        dent.addColorStop(0, `rgb(${mix(red, 255)}, ${mix(green, 226)}, ${mix(blue, 165)})`)
        dent.addColorStop(1, `rgb(${mix(red + 34, 226)}, ${mix(green + 34, 150)}, ${mix(blue + 34, 84)})`)
        context.shadowColor = `rgba(255, 196, 110, ${glow})`
        context.shadowBlur = 40 * glow
        context.fillStyle = dent
        context.beginPath()
        context.arc(0, 0, radiusX, 0, HandpanPainter.#Turn)
        context.fill()
        context.restore()
        const {body} = this.#layout
        context.strokeStyle = kind === 0 ? "rgba(255, 255, 255, 0.25)" : "#081519"
        context.lineWidth = kind === 0 ? 2 : large ? 7 : 5
        context.lineCap = "round"
        context.beginPath()
        // the cut of a tongue leaves it open towards the middle
        const inward = Math.atan2((body.y - y) / radiusY, (body.x - x) / radiusX)
        const gap = kind === 0 ? 0 : 0.62
        context.ellipse(x, y, radiusX, radiusY, 0, inward + gap, inward + HandpanPainter.#Turn - gap)
        context.stroke()
        context.fillStyle = glow > 0.5 ? "#2a1a10" : "#fff6e4"
        context.textAlign = "center"
        context.textBaseline = "middle"
        context.font = `bold ${large ? 27 : 24}px sans-serif`
        context.fillText(note, x, y + 1)
    }
}
