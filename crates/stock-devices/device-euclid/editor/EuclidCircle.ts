import {int} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {EuclidRhythm} from "./EuclidRhythm"

/** Paints a lane's steps on the outer ring, its accents on the middle ring and its bursts on the inner ring. */
export namespace EuclidCircle {
    export type Picture = {
        readonly steps: ReadonlyArray<EuclidRhythm.Step>
        readonly repeats: int
        readonly fade: number
        readonly playing: int
        readonly caption: string
        readonly rate: string
    }

    export const paint = (context: CanvasRenderingContext2D, width: number, height: number, theme: PluginEditorContext.Theme,
                          {steps, repeats, fade, playing, caption, rate}: Picture): void => {
        const size = Math.min(width, height)
        const centerX = width / 2
        const centerY = height / 2
        const outer = size * 0.42
        const count = Math.max(1, steps.length)
        const dot = Math.min(size * 0.035, Math.PI * outer / count * 0.42)
        const angleOf = (index: int): number => index / count * Math.PI * 2.0 - Math.PI * 0.5
        const at = (index: int, radius: number): [number, number] =>
            [centerX + Math.cos(angleOf(index)) * radius, centerY + Math.sin(angleOf(index)) * radius]
        const circle = (x: number, y: number, radius: number, fill: string): void => {
            context.beginPath()
            context.arc(x, y, radius, 0, Math.PI * 2.0)
            context.fillStyle = fill
            context.fill()
        }
        steps.forEach((step, index) => {
            const current = index === playing
            const [x, y] = at(index, outer)
            if (step.hit) {
                circle(x, y, dot * (current ? 1.35 : 1.0), theme.color(current ? "bright" : "red"))
            } else {
                circle(x, y, dot * 0.55, current ? theme.color("bright") : theme.color("shadow", 0.6))
            }
            if (!step.hit) {return}
            const [ax, ay] = at(index, outer * 0.74)
            circle(ax, ay, step.accent ? dot * 0.8 : dot * 0.25,
                step.accent ? theme.color("orange") : theme.color("shadow", 0.5))
            if (!step.burst) {return}
            for (let repeat = 0; repeat < repeats; repeat++) {
                const [bx, by] = at(index, outer * (0.56 - repeat * 0.07))
                circle(bx, by, dot * 0.45, theme.color("yellow", Math.max(0.1, 1.0 - Math.abs(fade) * (fade < 0.0 ? repeats - 1 - repeat : repeat) / (repeats - 1))))
            }
        })
        context.textAlign = "center"
        context.textBaseline = "middle"
        context.fillStyle = theme.color("cream")
        context.font = theme.font(Math.round(size * 0.09))
        context.fillText(caption, centerX, centerY - size * 0.03)
        context.fillStyle = theme.color("shadow")
        context.font = theme.font(Math.round(size * 0.06))
        context.fillText(rate, centerX, centerY + size * 0.07)
    }
}
