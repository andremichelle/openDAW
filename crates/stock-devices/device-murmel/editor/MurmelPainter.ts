import {clamp, int, unitValue} from "@opendaw/lib-std"
import {MarbleKnob} from "../../synth-parts/editor/MarbleKnob"
import {MurmelLabels} from "./MurmelLabels"

/** what a picture shows */
export type MurmelScene = {
    readonly page: int
    readonly kind: int
    readonly knobs: ReadonlyArray<unitValue>
    /** what the device tells, see `Live` */
    readonly live: Float32Array
    readonly wave: Float32Array
    readonly seconds: number
}

/** the pictures: everything a knob does is in its colour */
export namespace MurmelPainter {
    export const Colors: ReadonlyArray<string> = ["#ffc83d", "#ff6f9f", "#4fd6b0", "#6f93ff"]
    const [Yellow, Pink, Green, Blue] = Colors
    const Cream = "#f3ecdd"
    const Faint = "rgba(243, 236, 221, 0.22)"
    const Tau = Math.PI * 2
    /** the order of the numbers the device tells */
    export const Live = {level: 0, envelope: 1, wobble: 2, angle: 3, count: 4, steps: 5, pitch: 6, place: 7, pieces: 8, perPiece: 4}
    const Height = 300

    type Pen = CanvasRenderingContext2D
    type Painter = (pen: Pen, width: number, scene: MurmelScene) => void
    type Piece = { readonly x: number, readonly y: number, readonly flash: number, readonly pitch: int }

    // the same everywhere without a memory
    const noise = (seed: number): unitValue => {
        const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453
        return value - Math.floor(value)
    }

    const circle = (pen: Pen, x: number, y: number, radius: number, color: string): void => {
        pen.beginPath()
        pen.arc(x, y, Math.max(radius, 0), 0, Tau)
        pen.fillStyle = color
        pen.fill()
    }

    const line = (pen: Pen, color: string, width: number, points: ReadonlyArray<readonly [number, number]>): void => {
        pen.beginPath()
        points.forEach(([x, y]) => pen.lineTo(x, y))
        pen.strokeStyle = color
        pen.lineWidth = width
        pen.stroke()
    }

    const marble = (pen: Pen, x: number, y: number, radius: number, color: string, flash: number = 0): void => {
        if (flash > 0.02) {
            pen.globalAlpha = Math.min(flash, 1) * 0.4
            circle(pen, x, y, radius * (1.4 + flash * 0.8), color)
            pen.globalAlpha = 1
        }
        circle(pen, x, y, radius, color)
        pen.globalAlpha = 0.65
        circle(pen, x - radius * 0.32, y - radius * 0.35, radius * 0.24, "#ffffff")
        pen.globalAlpha = 1
    }

    const text = (pen: Pen, words: string, x: number, y: number, color: string, size: number = 17): void => {
        pen.font = `${size}px Rubik, sans-serif`
        pen.textAlign = "center"
        pen.fillStyle = color
        pen.fillText(words, x, y)
    }

    const pitchColor = (pitch: int): string => `hsl(${(pitch % 12) * 30 + 20}, 90%, 68%)`

    const piecesOf = (live: Float32Array): ReadonlyArray<Piece> => Array.from({length: live[Live.count]}, (_, index) => {
        const [x, y, flash, pitch] = live.subarray(Live.pieces + index * Live.perPiece)
        return {x, y, flash, pitch}
    })

    const loud = (live: Float32Array): number => Math.min(live[Live.level] * 2.2, 1)

    const string: Painter = (pen, width, {knobs: [bright, place, metal, long], live, seconds}) => {
        const [from, to, middle] = [70, width - 70, 150]
        const swing = loud(live)
        const at = 0.5 - place * 0.45
        const shape = (index: int, strength: number): number =>
            [1, 2, 3, 4].reduce((sum, number) => sum + Math.sin(Math.PI * number * index / 80) * Math.sin(Math.PI * number * at)
                * Math.cos(seconds * (19 + number * 13)) / (number ** (1.6 - bright)), 0) * strength
        for (let ghost = Math.round(1 + long * 5); ghost >= 0; ghost--) {
            pen.globalAlpha = ghost === 0 ? 1 : 0.22
            const points = Array.from({length: 81}, (_, index): readonly [number, number] =>
                [from + (to - from) * index / 80, middle + shape(index, swing * 62 * (1 + ghost * 0.35)) + (ghost === 0 ? 0 : Math.sin(Math.PI * index / 80) * ghost * 9 * long)])
            line(pen, ghost === 0 ? `hsl(44, 100%, ${58 + bright * 26}%)` : Blue, ghost === 0 ? 4 + metal * 13 : 2, points)
        }
        pen.globalAlpha = 1
        for (const x of [from, to]) {
            circle(pen, x, middle, 20, Cream)
            circle(pen, x, middle, 9, metal > 0.03 ? Green : "#17151f")
        }
        const x = from + (to - from) * at
        marble(pen, x, middle - 34 - (1 - Math.min(swing * 3, 1)) * 14, 15, Pink)
        if (metal > 0.03) {for (let index = 1; index < 9; index++) {circle(pen, from + (to - from) * index / 9, middle + 60 + 24 * metal, 2 + metal * 5, Green)}}
    }

    const star: Painter = (pen, width, {knobs: [ratio, sparkle, glow, scratch], live, seconds}) => {
        const [x, y, swing] = [width / 2, 150, loud(live)]
        const spikes = 3 + Math.min(Math.floor(ratio * 10), 9)
        for (let index = 0; index < 26; index++) {
            const far = 125 + noise(index) * width * 0.35
            const angle = noise(index + 50) * Tau
            pen.globalAlpha = 0.25 + 0.75 * Math.abs(Math.sin(seconds * (1 + noise(index) * 3) + index)) * sparkle
            circle(pen, x + Math.cos(angle) * far, y + Math.sin(angle) * far * 0.55, 1.5 + noise(index + 9) * 3 * (0.4 + sparkle), Pink)
        }
        pen.globalAlpha = 0.1 + glow * 0.22 + swing * 0.15
        circle(pen, x, y, 95 + glow * 38 + swing * 14, Green)
        pen.globalAlpha = 1
        const points = Array.from({length: spikes * 2 + 1}, (_, index): readonly [number, number] => {
            const inner = index % 2 === 1
            const radius = (inner ? 62 - sparkle * 26 : 72 + sparkle * 34 + swing * 16) + (noise(index % (spikes * 2) + Math.floor(seconds * 14)) - 0.5) * scratch * 34
            const angle = index / (spikes * 2) * Tau + seconds * 0.25
            return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius]
        })
        line(pen, scratch > 0.03 ? Blue : Yellow, 5, points)
        pen.fillStyle = Yellow
        pen.fill()
        for (const side of [-1, 1]) {circle(pen, x + side * 16, y - 6, 5 + swing * 3, "#17151f")}
        pen.beginPath()
        pen.arc(x, y + 7, 13, 0.25, Math.PI - 0.25)
        pen.strokeStyle = "#17151f"
        pen.lineWidth = 4
        pen.stroke()
    }

    const cloud: Painter = (pen, width, {knobs: [color, wide, high, air], live, seconds}) => {
        const swing = loud(live)
        const puffs: ReadonlyArray<readonly [number, number, number]> = [[-0.9, 0, 56], [0.9, 4, 54], [-0.42, -26, 68], [0.45, -30, 70], [0, -8, 82]]
        for (let index = 0; index < 3; index++) {
            pen.globalAlpha = Math.min(high * 1.6, 1) * 0.8
            const x = width / 2 + (index - 1) * (90 + wide * 90)
            circle(pen, x, 78 - high * 26 + Math.sin(seconds * 0.8 + index * 2) * 7, 12 + high * 22, Green)
        }
        pen.globalAlpha = 0.92
        puffs.forEach(([x, y, radius], index) => circle(pen, width / 2 + x * (70 + wide * 150) + Math.sin(seconds * 0.6 + index * 1.7) * 7,
            178 + y + Math.sin(seconds * 0.9 + index) * 5, radius * (0.86 + swing * 0.2), `hsl(${42 + index * 2}, ${30 + color * 70}%, ${86 - color * 20}%)`))
        pen.globalAlpha = 1
        for (let index = 0; index < Math.round(air * 16); index++) {
            const start = (noise(index) * width + seconds * (60 + noise(index + 3) * 120)) % (width + 80) - 60
            const y = 40 + noise(index + 20) * 225
            line(pen, Blue, 3, Array.from({length: 9}, (_, step): readonly [number, number] => [start + step * 7, y + Math.sin(step * 0.8 + seconds * 3) * 4]))
        }
        for (const side of [-1, 1]) {circle(pen, width / 2 + side * 20, 166, 5, "#17151f")}
        pen.beginPath()
        pen.ellipse(width / 2, 186, 9, 3 + swing * 10, 0, 0, Tau)
        pen.fillStyle = Pink
        pen.fill()
    }

    const Mouths: ReadonlyArray<readonly [number, number]> = [[46, 34], [58, 17], [62, 7], [27, 30], [15, 15]]

    const robot: Painter = (pen, width, {knobs: [mouth, size, hoarse, chatter], live, seconds}) => {
        const swing = loud(live)
        const scale = 0.8 + size * 0.32
        const talk = Math.sin(seconds * (2 + chatter * 9)) * chatter * 0.5 * Math.min(swing * 4, 1)
        const place = clamp(mouth + talk, 0, 1) * 4
        const vowel = Math.min(Math.floor(place), 3)
        const mix = (side: 0 | 1): number => Mouths[vowel][side] + (Mouths[vowel + 1][side] - Mouths[vowel][side]) * (place - vowel)
        pen.save()
        pen.translate(width / 2, 160)
        pen.scale(scale, scale)
        line(pen, Cream, 5, [[0, -100], [Math.sin(seconds * (3 + chatter * 9)) * chatter * 24, -128]])
        marble(pen, Math.sin(seconds * (3 + chatter * 9)) * chatter * 24, -132, 11, Blue, swing)
        pen.beginPath()
        pen.roundRect(-105, -100, 210, 200, 38)
        pen.fillStyle = Pink
        pen.fill()
        for (const side of [-1, 1]) {
            circle(pen, side * 113, 0, 15, Cream)
            circle(pen, side * 44, -36, 27, Cream)
            circle(pen, side * 44 + Math.sin(seconds * 0.7) * 7, -36, 12, "#17151f")
        }
        pen.beginPath()
        pen.ellipse(0, 40, mix(0), mix(1) * (0.35 + 0.65 * Math.min(swing * 3, 1)) + 3, 0, 0, Tau)
        pen.fillStyle = Yellow
        pen.fill()
        pen.beginPath()
        pen.ellipse(0, 40, mix(0) * 0.72, mix(1) * 0.62 * Math.min(swing * 3, 1), 0, 0, Tau)
        pen.fillStyle = "#17151f"
        pen.fill()
        pen.restore()
        for (let index = 0; index < Math.round(hoarse * 26); index++) {
            const side = index % 2 === 0 ? -1 : 1
            const far = 150 + noise(index + Math.floor(seconds * 9)) * 150
            circle(pen, width / 2 + side * far, 190 + (noise(index * 3 + Math.floor(seconds * 9)) - 0.5) * 100, 3, Green)
        }
    }

    const pixel: Painter = (pen, width, {knobs: [thin, coarse, hop, slide], live, wave}) => {
        const size = Math.round(10 + coarse * 26)
        const columns = Math.floor((width - 60) / size)
        const peak = wave.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0.08)
        const scale = Math.min(loud(live) * 3, 1)
        for (let column = 0; column < columns; column++) {
            const still = column / columns * 4 % 1 < 0.5 - thin * 0.43 ? 1 : -1
            const value = scale > 0.02 ? wave[Math.floor(column / columns * wave.length)] / peak * scale : still * 0.5
            const rows = Math.round(value * 88 / size)
            const x = 30 + column * size
            for (let row = Math.min(rows, 0); row <= Math.max(rows, 0); row++) {
                pen.fillStyle = row === rows ? Yellow : coarse > 0.03 ? Pink : Faint
                pen.globalAlpha = row === rows ? 1 : 0.35
                pen.fillRect(x, 150 - row * size - size / 2, size - 2, size - 2)
            }
        }
        pen.globalAlpha = 1
        const jumps = Math.round(hop * 8)
        for (let index = 0; index < jumps; index++) {
            pen.fillStyle = Green
            pen.fillRect(34 + index * 26, 268 - (index % 4) * 9, 18, 9)
        }
        if (slide > 0.02) {line(pen, Blue, 6, [[width - 40 - slide * 130, 258 - slide * 60], [width - 34, 270]])}
    }

    const bottle: Painter = (pen, width, {knobs: [breath, tip, flutter, neck], live, seconds}) => {
        const swing = loud(live)
        const throat = 15 + neck * 26
        pen.save()
        pen.translate(width / 2 + 24, 165)
        pen.rotate(-tip * 0.5 + Math.sin(seconds * 34) * flutter * swing * 0.05)
        const outline = () => {
            pen.beginPath()
            pen.moveTo(-throat, -122)
            pen.lineTo(-throat, -62)
            pen.bezierCurveTo(-throat, -30, -66, -30, -66, 10)
            pen.lineTo(-66, 92)
            pen.quadraticCurveTo(-66, 112, -46, 112)
            pen.lineTo(46, 112)
            pen.quadraticCurveTo(66, 112, 66, 92)
            pen.lineTo(66, 10)
            pen.bezierCurveTo(66, -30, throat, -30, throat, -62)
            pen.lineTo(throat, -122)
        }
        outline()
        pen.save()
        pen.clip()
        pen.beginPath()
        const level = 62 - tip * 80
        for (let x = -90; x <= 90; x += 6) {pen.lineTo(x, level + Math.sin(x * 0.07 + seconds * 5) * (2 + swing * 9 + flutter * 5) + x * tip * 0.5)}
        pen.lineTo(90, 130)
        pen.lineTo(-90, 130)
        pen.fillStyle = Pink
        pen.fill()
        pen.restore()
        outline()
        pen.strokeStyle = Cream
        pen.lineWidth = 7
        pen.lineJoin = "round"
        pen.stroke()
        line(pen, Blue, 9, [[-throat - 6, -122], [-throat + 6, -122]])
        line(pen, Blue, 9, [[throat - 6, -122], [throat + 6, -122]])
        pen.restore()
        for (let index = 0; index < Math.round(2 + breath * 7); index++) {
            const run = (seconds * (0.5 + swing * 1.6) + noise(index)) % 1
            const x = width / 2 - 300 + run * 230
            pen.globalAlpha = Math.sin(run * Math.PI) * (0.35 + swing)
            line(pen, Yellow, 4, Array.from({length: 10}, (_, step): readonly [number, number] =>
                [x + step * 7, 30 + noise(index + 7) * 44 + tip * 14 + Math.sin(step * 0.7 + index + seconds * 4) * (3 + flutter * 7)]))
        }
        pen.globalAlpha = 1
        if (flutter > 0.03) {for (const side of [-1, 1]) {line(pen, Green, 4, [[width / 2 + side * 120 + 24, 150 - flutter * 30], [width / 2 + side * (120 + flutter * 14) + 24, 165], [width / 2 + side * 120 + 24, 180 + flutter * 30]])}}
    }

    // the marble rolls where the loudness is, up the attack, down the rest
    const state = {envelope: 0, x: 0}
    const envelope: Painter = (pen, width, {knobs: [attack, decay, sustain, release], live}) => {
        const [left, bottom, high] = [40, 262, 215]
        const room = (width - 80) / 4
        const lengths = [12 + attack * (room - 12), 12 + decay * (room - 12), room * 0.8, 12 + release * (room - 12)]
        const starts = lengths.map((_, index) => lengths.slice(0, index).reduce((sum, length) => sum + length, left))
        const fall = (turn: number): number => (Math.exp(-turn * 4) - Math.exp(-4)) / (1 - Math.exp(-4))
        const shape = (part: int, turn: number): number => part === 0 ? 1 - fall(turn) : part === 1 ? sustain + (1 - sustain) * fall(turn) : part === 2 ? sustain : sustain * fall(turn)
        const colors = [Yellow, Pink, Green, Blue]
        const point = (part: int, turn: number): readonly [number, number] => [starts[part] + lengths[part] * turn, bottom - shape(part, turn) * high]
        lengths.forEach((_, part) => {
            const points = Array.from({length: 25}, (_, index) => point(part, index / 24))
            line(pen, colors[part], 9, points)
            pen.lineTo(points[24][0], bottom)
            pen.lineTo(points[0][0], bottom)
            pen.globalAlpha = 0.22
            pen.fillStyle = colors[part]
            pen.fill()
            pen.globalAlpha = 1
        })
        line(pen, Faint, 3, [[left - 14, bottom + 5], [width - 26, bottom + 5]])
        const value = live[Live.envelope]
        const inverse = (part: int): number => {
            const steps = Array.from({length: 49}, (_, index) => index / 48)
            return steps.reduce((best, turn) => Math.abs(shape(part, turn) - value) < Math.abs(shape(part, best) - value) ? turn : best, 0)
        }
        const rises = value > state.envelope + 1e-5
        const [part, turn] = value <= 0 ? [0, 0] : rises ? [0, inverse(0)] : Math.abs(value - sustain) < 0.004 ? [2, 0.5] : value > sustain ? [1, inverse(1)] : [3, inverse(3)]
        state.envelope = value
        const [x, y] = point(part, turn)
        // it rolls and does not jump
        state.x = value <= 0 ? x : state.x + (x - state.x) * 0.35
        marble(pen, state.x, y - 20, 16, Cream, value * 0.6)
    }

    const wobble: Painter = (pen, width, {kind, knobs: [rate, amount, shape, delay], live, seconds}) => {
        const form = Math.min(Math.round(shape * 4), 4)
        const value = (phase: number): number => {
            const turn = phase - Math.floor(phase)
            return form === 0 ? Math.sin(turn * Tau) : form === 1 ? 1 - 4 * Math.abs((turn + 0.25) % 1 - 0.5) : form === 2 ? 1 - 2 * turn
                : form === 3 ? (turn < 0.5 ? 1 : -1) : noise(Math.floor(phase)) * 2 - 1
        }
        const [from, to] = [50, width - 190]
        const height = 18 + amount * 88
        const points = Array.from({length: 241}, (_, index): readonly [number, number] => {
            const part = index / 240
            const grown = delay < 0.01 ? 1 : Math.min(part / delay, 1)
            return [from + (to - from) * part, 140 - value(part * (1.5 + rate * 9) - seconds * 0.4) * height * grown]
        })
        line(pen, Pink, 6 + amount * 4, points)
        if (delay > 0.01) {line(pen, Blue, 5, [[from, 262], [from + (to - from) * delay, 262]])}
        for (let index = 0; index < Math.round(2 + rate * 12); index++) {circle(pen, from + index * 17, 282, 4, Yellow)}
        const x = width - 105
        const y = 140 - live[Live.wobble] * height
        line(pen, Green, 5, Array.from({length: 13}, (_, step): readonly [number, number] => [x + (step === 0 || step === 12 ? 0 : step % 2 === 0 ? 14 : -14), 20 + (y - 46) * step / 12]))
        marble(pen, x, y, 28, Colors[kind] ?? Cream, amount * 0.3)
        text(pen, MurmelLabels.Targets[kind], x, 288, Cream)
    }

    const off: Painter = (pen, width, {live, seconds}) => {
        const swing = loud(live)
        for (let index = 0; index < 4; index++) {
            marble(pen, width / 2 + (index - 1.5) * 74, 160 - Math.abs(Math.sin(seconds * 5 + index * 0.7)) * swing * 80, 26, Colors[index], swing * 0.5)
        }
        text(pen, "Such dir rechts etwas aus", width / 2, 250, Cream)
    }

    const cave: Painter = (pen, width, {knobs: [size, dark, drift, amount], live, seconds}) => {
        const swing = loud(live)
        const rings = 3 + Math.round(size * 6)
        for (let index = rings; index > 0; index--) {
            const far = index / rings
            const move = Math.sin(seconds * 1.3 + index) * drift * 14
            pen.globalAlpha = (0.12 + amount * 0.5) * (1.15 - far * (0.35 + dark * 0.6))
            pen.beginPath()
            pen.ellipse(width / 2 + move, 285, (70 + size * 260) * far + 40, (80 + size * 165) * far + 18, 0, Math.PI, Tau)
            pen.strokeStyle = index % 2 === 0 ? Yellow : Blue
            pen.lineWidth = 7 + swing * 9 * (1 - far)
            pen.stroke()
        }
        pen.globalAlpha = 1
        const spikes = 9
        for (let index = 0; index < spikes; index++) {
            const x = (index + 0.5) / spikes * width
            pen.beginPath()
            pen.moveTo(x - 21, 0)
            pen.lineTo(x, 16 + noise(index + 3) * 30 + dark * 38)
            pen.lineTo(x + 21, 0)
            pen.fillStyle = Pink
            pen.fill()
        }
        marble(pen, width / 2 + Math.sin(seconds * 1.3) * drift * 30, 262, 17, Green, swing)
    }

    const pingpong: Painter = (pen, width, {knobs: [distance, often, fog, amount], live, seconds}) => {
        const swing = loud(live)
        const run = seconds * (1.9 - distance * 1.4)
        const at = (time: number): readonly [number, number] => {
            const turn = time % 2
            const across = turn < 1 ? turn : 2 - turn
            return [96 + across * (width - 192), 205 - Math.abs(Math.sin(time * Math.PI)) * 110]
        }
        line(pen, Faint, 5, [[40, 236], [width - 40, 236]])
        line(pen, Cream, 5, [[width / 2, 236], [width / 2, 196]])
        for (let index = Math.round(1 + often * 11); index > 0; index--) {
            const [x, y] = at(run + 200 - index * 0.055)
            pen.globalAlpha = (0.12 + amount * 0.5) * (1 - index / 13)
            circle(pen, x, y, 15 + fog * index * 2.6, fog > 0.03 ? Green : Pink)
        }
        pen.globalAlpha = 1
        const [x, y] = at(run + 200)
        marble(pen, x, y, 17, Blue, swing)
        const beat = run % 1
        for (const side of [0, 1]) {
            const hit = Math.floor(run + 200) % 2 === side ? Math.max(0, 1 - beat * 5) : 0
            pen.beginPath()
            pen.roundRect(side === 0 ? 56 - hit * 8 : width - 74 + hit * 8, 150, 18, 82, 9)
            pen.fillStyle = side === 0 ? Yellow : Pink
            pen.fill()
        }
        text(pen, MarbleKnob.stepOf(MurmelLabels.Times, distance), width / 2, 280, Yellow, 20)
    }

    const carousel: Painter = (pen, width, {knobs: [rate, pull, around, amount], live, seconds}) => {
        const swing = loud(live)
        const turn = seconds * Tau * 0.08 * 2 ** (rate * 4)
        const [wide, middle] = [90 + around * 190, 178]
        pen.beginPath()
        pen.ellipse(width / 2, middle + 42, wide + 30, 26 + around * 14, 0, 0, Tau)
        pen.fillStyle = Faint
        pen.fill()
        const riders = Array.from({length: 6}, (_, index) => {
            const angle = turn + index / 6 * Tau
            return {x: Math.sin(angle), depth: Math.cos(angle), index}
        }).toSorted((first, second) => first.depth - second.depth)
        const pole = () => {
            pen.beginPath()
            pen.moveTo(width / 2 - wide * 0.8 - 30, 72)
            pen.lineTo(width / 2, 18)
            pen.lineTo(width / 2 + wide * 0.8 + 30, 72)
            pen.fillStyle = Pink
            pen.fill()
            line(pen, Cream, 9, [[width / 2, 60], [width / 2, middle + 42]])
        }
        riders.forEach(({x, depth, index}, order) => {
            if (order === 3) {pole()}
            const [at, y] = [width / 2 + x * wide, middle + depth * 26 - Math.abs(Math.sin(turn * 2 + index)) * (8 + swing * 14)]
            line(pen, Faint, 3, [[at, 72], [at, y]])
            for (let echo = Math.round(amount * 4); echo > 0; echo--) {
                pen.globalAlpha = 0.13
                circle(pen, at - echo * 9 * Math.sign(depth), y, 20 + depth * 6 + echo * 3, Blue)
            }
            pen.globalAlpha = 1
            marble(pen, at, y, 19 + depth * 6, Colors[index % 4], swing * 0.4)
        })
        for (let index = 0; index < Math.round(pull * 6); index++) {
            pen.globalAlpha = 0.5
            pen.beginPath()
            pen.ellipse(width / 2, middle + 42, wide + 46 + index * 13, 42 + index * 7, 0, turn + index, turn + index + 1.6)
            pen.strokeStyle = Pink
            pen.lineWidth = 4
            pen.stroke()
        }
        pen.globalAlpha = 1
    }

    const tape: Painter = (pen, width, {knobs: [wow, rate, dull, dirt], live, seconds}) => {
        const swing = loud(live)
        const [left, right] = [width / 2 - 98, width / 2 + 98]
        const wave = Math.sin(seconds * (0.4 + rate * rate * 7) * Tau)
        pen.beginPath()
        pen.roundRect(width / 2 - 205, 28, 410, 240, 24)
        pen.fillStyle = `hsl(163, ${62 - dull * 45}%, ${57 - dull * 24}%)`
        pen.fill()
        pen.beginPath()
        pen.roundRect(width / 2 - 168, 62, 336, 124, 62)
        pen.fillStyle = "#17151f"
        pen.fill()
        for (const x of [left, right]) {
            const angle = seconds * 1.8 + wave * wow * 0.9
            circle(pen, x, 124, 47, Cream)
            circle(pen, x, 124, 17, "#17151f")
            for (let tooth = 0; tooth < 6; tooth++) {circle(pen, x + Math.cos(angle + tooth / 6 * Tau) * 31, 124 + Math.sin(angle + tooth / 6 * Tau) * 31, 6, Yellow)}
        }
        line(pen, Pink, 6, Array.from({length: 41}, (_, index): readonly [number, number] =>
            [width / 2 - 165 + index * 8.25, 226 + Math.sin(index * 0.35 + seconds * (1 + rate * 9)) * (1 + wow * 19)]))
        for (let index = 0; index < Math.round(dirt * 34); index++) {
            circle(pen, width / 2 - 190 + noise(index) * 380, 40 + noise(index + 60) * 215, 2 + noise(index + 30) * 4 * (0.6 + swing), Blue)
        }
    }

    const stutter: Painter = (pen, width, {knobs: [length, often, brake, crumbs], live, wave}) => {
        const parts = [2, 3, 4, 8, 16][Math.min(Math.floor(length * 5), 4)]
        const [from, room] = [40, width - 80]
        const now = live[Live.place] % 1
        const peak = wave.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0.12)
        for (let part = 0; part < parts; part++) {
            const stuck = part > 0
            const [x, wide] = [from + part / parts * room, room / parts - 6]
            const high = 92 * (1 - (stuck ? brake * part / parts * 0.7 : 0))
            pen.globalAlpha = stuck ? 0.15 + often * 0.85 : 1
            pen.beginPath()
            pen.roundRect(x, 145 - high, wide, high * 2, Math.min(14, wide / 3))
            pen.fillStyle = stuck ? Pink : Yellow
            pen.fill()
            const bars = Math.max(3, Math.floor(wide / (6 + crumbs * 16)))
            for (let bar = 0; bar < bars; bar++) {
                const value = Math.abs(wave[Math.floor(bar / bars * 120)]) / peak
                pen.fillStyle = crumbs > 0.03 ? Blue : "#17151f"
                pen.fillRect(x + 5 + bar * (wide - 8) / bars, 145 - (6 + value * high * 0.7), Math.max(2, (wide - 8) / bars - 2), 12 + value * high * 1.4)
            }
        }
        pen.globalAlpha = 1
        if (brake > 0.02) {line(pen, Green, 6, [[from, 262], [from + room * brake, 262]])}
        line(pen, Cream, 4, [[from + now * room, 32], [from + now * room, 250]])
    }

    const waits = (pen: Pen, width: number): void => text(pen, "Halt unten ein paar Tasten gedrückt", width / 2, 156, Cream)

    const drum: Painter = (pen, width, {knobs: [weight, turning, bounce], live}) => {
        const radius = 116
        const [x, y] = [width / 2, 150]
        const corner = radius / Math.cos(Math.PI / 6)
        const angle = live[Live.angle] * Tau
        const corners = Array.from({length: 7}, (_, index): readonly [number, number] => {
            const at = angle + (index + 0.5) / 6 * Tau
            return [x + Math.cos(at) * corner, y + Math.sin(at) * corner]
        })
        pen.lineJoin = "round"
        line(pen, Pink, 6 + turning * 5, corners)
        pen.fillStyle = "rgba(255, 111, 159, 0.09)"
        pen.fill()
        corners.slice(0, 6).forEach(([x, y]) => circle(pen, x, y, 7 + bounce * 5, Green))
        const pull = 20 + weight * 46
        line(pen, Yellow, 6, [[70, 150 - pull], [70, 150 + pull]])
        line(pen, Yellow, 6, [[56, 134 + pull], [70, 150 + pull], [84, 134 + pull]])
        const pieces = piecesOf(live)
        if (pieces.length === 0) {waits(pen, width)}
        pieces.forEach(piece => marble(pen, x + piece.x * radius, y + piece.y * radius, 0.12 * radius, pitchColor(piece.pitch), piece.flash))
    }

    const ball: Painter = (pen, width, {knobs: [_, bounce, stairs], live}) => {
        const pieces = piecesOf(live)
        const step = Math.min(Math.floor(stairs * 9), 8) - 4
        line(pen, Pink, 7 + bounce * 5, [[40, 262], [width - 40, 262]])
        for (let index = 0; index < 5; index++) {if (step !== 0) {line(pen, Green, 6, [[width - 150 + index * 22, 56 - (index - 2) * step * 2.4], [width - 132 + index * 22, 56 - (index - 2) * step * 2.4]])}}
        if (pieces.length === 0) {
            text(pen, "Tipp unten auf eine Taste", width / 2, 156, Cream)
            return
        }
        pieces.forEach(({y, flash, pitch}) => {
            const x = 70 + (pitch - 24) / 84 * (width - 140)
            pen.globalAlpha = 0.25
            circle(pen, x, 262, 22 - y * 13, "#000000")
            pen.globalAlpha = 1
            marble(pen, x, 238 - y * 195, 19, pitchColor(pitch), flash)
        })
    }

    const caterpillar: Painter = (pen, width, {knobs: [_steps, _way, octaves, length], live, seconds}) => {
        const pieces = piecesOf(live).toSorted((first, second) => first.pitch - second.pitch)
        const count = pieces.length
        const floor = 236
        line(pen, Pink, 6, [[30, floor + 24], [width - 30, floor + 24]])
        if (count === 0) {waits(pen, width)}
        const gap = Math.min(62, (width - 210) / Math.max(count, 1))
        const begin = width / 2 - (count - 1) * gap / 2 - 20
        const crawl = live[Live.steps]
        pieces.forEach(({flash, pitch}, index) => {
            const x = begin + index * gap
            const y = floor - 24 - Math.max(0, Math.sin(crawl * 1.6 + index * 1.2)) * 16 - flash * 26
            line(pen, Cream, 4, [[x - 9, y + 20], [x - 11, floor + 22]])
            line(pen, Cream, 4, [[x + 9, y + 20], [x + 11, floor + 22]])
            marble(pen, x, y, 29, pitchColor(pitch), flash)
        })
        if (count > 0) {
            const [x, y] = [begin + count * gap, floor - 42 + Math.sin(seconds * 3) * 4]
            for (const side of [-1, 1]) {line(pen, Cream, 4, [[x + side * 9, y - 26], [x + side * 17, y - 48]])}
            circle(pen, x, y, 33, Yellow)
            for (const side of [-1, 1]) {circle(pen, x + side * 11 + 4, y - 5, 5, "#17151f")}
        }
        for (let index = 0; index <= Math.min(Math.floor(octaves * 4), 3); index++) {
            pen.beginPath()
            pen.roundRect(44, 92 - index * 20, 24 + length * 70, 11, 5)
            pen.fillStyle = index % 2 === 0 ? Green : Blue
            pen.fill()
        }
    }

    const rain: Painter = (pen, width, {knobs: [drops, spread, puddle], live, seconds}) => {
        const pieces = piecesOf(live)
        const step = Math.min(Math.floor(spread * 3), 2)
        for (let index = 0; index < 5; index++) {circle(pen, width / 2 + (index - 2) * (44 + step * 34), 48 + (index % 2) * 9, 36 + (index === 2 ? 10 : 0), "#4b4660")}
        for (let index = 0; index < Math.round(4 + drops * 34); index++) {
            const run = (seconds * (0.7 + noise(index) * 0.5) + noise(index + 40)) % 1
            const x = width / 2 + (noise(index + 80) - 0.5) * (260 + step * 170)
            pen.globalAlpha = pieces.length === 0 ? 0.18 : 0.4
            line(pen, Yellow, 3, [[x, 86 + run * 160], [x - 2, 100 + run * 160]])
        }
        pen.globalAlpha = 1
        if (pieces.length === 0) {
            waits(pen, width)
            return
        }
        pieces.forEach(({x: at, flash, pitch}) => {
            const x = width / 2 + at * (150 + step * 85)
            pen.beginPath()
            pen.ellipse(x, 262, 16 + (1 - flash) * (22 + puddle * 60), 5 + (1 - flash) * (5 + puddle * 12), 0, 0, Tau)
            pen.strokeStyle = Green
            pen.globalAlpha = Math.min(flash * 1.4, 1)
            pen.lineWidth = 5
            pen.stroke()
            marble(pen, x, 250 - flash * 6, 15, pitchColor(pitch), flash)
            pen.globalAlpha = 1
        })
    }

    const Pictures: ReadonlyArray<ReadonlyArray<Painter>> = [
        [string, star, cloud, robot, pixel, bottle], [envelope], [wobble], [off, cave, pingpong, carousel, tape, stutter], [off, drum, ball, caterpillar, rain]
    ]

    /** `width` and `height` in pixels, the pictures are drawn 300 high */
    export const paint = (pen: Pen, width: number, height: number, scene: MurmelScene): void => {
        const scale = height / Height
        const pictures = Pictures[scene.page]
        pen.clearRect(0, 0, width, height)
        pen.save()
        pen.scale(scale, scale)
        pen.lineCap = "round"
        const picture = pictures[pictures.length === 1 ? 0 : scene.kind]
        picture(pen, width / scale, scene)
        pen.restore()
    }
}
