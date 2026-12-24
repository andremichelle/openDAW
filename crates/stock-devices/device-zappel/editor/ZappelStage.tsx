import css from "./ZappelStage.sass?inline"
import {int, unitValue} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {AnimationFrame, Events, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {ZappelLabels} from "./ZappelLabels"
import type {ZappelMachine} from "./ZappelMachine"
import {ZappelPattern} from "./ZappelPattern"

const className = Html.adoptStyleSheet(css, "ZappelStage")

type Figure = { hits: number, jump: number, speed: number, squash: number, level: unitValue }

/** the band: a figure for every track that jumps when it plays, a tap chooses it */
export const ZappelStage = (context: PluginEditorContext, machine: ZappelMachine): HTMLElement => {
    const {lifecycle, parameters, project} = context
    const {Tracks, pathOf} = ZappelPattern
    const figures = Array.from({length: Tracks}, (): Figure => ({hits: -1, jump: 0, speed: 0, squash: 0, level: 0}))
    const clock = {last: performance.now(), dirty: true}
    const body = (pen: CanvasRenderingContext2D, track: int, width: number, height: number) => {
        pen.beginPath()
        switch (track) {
            case 0: pen.ellipse(0, -height / 2, width / 2, height / 2, 0, 0, Math.PI * 2); break
            case 1: pen.roundRect(-width * 0.44, -height, width * 0.88, height, width * 0.12); break
            case 2: {
                pen.moveTo(0, -height * 1.1)
                pen.quadraticCurveTo(width * 0.6, 0, width * 0.46, 0)
                pen.lineTo(-width * 0.46, 0)
                pen.quadraticCurveTo(-width * 0.6, 0, 0, -height * 1.1)
                break
            }
            case 3: pen.roundRect(-width * 0.3, -height * 0.95, width * 0.6, height * 0.95, width * 0.3); break
            case 4: pen.roundRect(-width * 0.52, -height * 0.85, width * 1.04, height * 0.85, [width * 0.5, width * 0.5, width * 0.1, width * 0.1]); break
            case 5: {
                pen.moveTo(-width * 0.4, 0)
                pen.lineTo(-width * 0.46, -height)
                pen.lineTo(-width * 0.18, -height * 0.78)
                pen.lineTo(width * 0.18, -height * 0.78)
                pen.lineTo(width * 0.46, -height)
                pen.lineTo(width * 0.4, 0)
                break
            }
            case 6: {
                [[0, 0.7, 0.3], [-0.26, 0.26, 0.26], [0.26, 0.26, 0.26]].forEach(([x, y, radius]) => {
                    pen.moveTo(width * (x + radius), -height * y)
                    pen.ellipse(width * x, -height * y, width * radius, height * radius, 0, 0, Math.PI * 2)
                })
                break
            }
            default: {
                Array.from({length: 12}, (_, point) => {
                    const [angle, radius] = [point / 12 * Math.PI * 2, point % 2 === 0 ? 0.54 : 0.42]
                    pen.lineTo(Math.cos(angle) * width * radius, -height * 0.5 + Math.sin(angle) * height * radius)
                })
            }
        }
        pen.closePath()
        pen.fill()
    }
    const canvas = DefaultFactory.of(context).canvas(({context: pen, width, height}) => {
        pen.clearRect(0, 0, width, height)
        const column = width / Tracks
        const size = Math.min(column * 0.72, height * 0.46)
        const floor = height * 0.76
        pen.textAlign = "center"
        pen.font = `${Math.round(Math.min(column * 0.2, height * 0.11))}px sans-serif`
        figures.forEach(({jump, squash, level}, track) => {
            const {color, name} = ZappelLabels.Tracks[track]
            const muted = parameters.boolean(pathOf(track, "Mute")).getValue()
            const chosen = track === machine.track.getValue()
            pen.save()
            pen.globalAlpha = muted ? 0.25 : 1
            pen.translate((track + 0.5) * column, floor)
            pen.fillStyle = "rgba(0,0,0,0.35)"
            pen.beginPath()
            pen.ellipse(0, 0, size * 0.42 * (1 - jump * 0.4), size * 0.07, 0, 0, Math.PI * 2)
            pen.fill()
            pen.fillStyle = chosen ? color : "#9aa1ad"
            pen.fillText(name, 0, height * 0.14)
            pen.translate(0, -jump * height * 0.25)
            pen.fillStyle = color
            body(pen, track, size * (1 + squash * 0.25), size * (1 - squash * 0.25))
            pen.fillStyle = "#17191d"
            const eyes = -size * (track === 6 ? 0.7 : 0.55) * (1 - squash * 0.25)
            const closed = muted || project.isPlaying.getValue() && squash > 0.5
            ;[-1, 1].forEach(side => {
                pen.beginPath()
                pen.ellipse(side * size * 0.12, eyes, size * 0.055, size * (closed ? 0.012 : 0.07), 0, 0, Math.PI * 2)
                pen.fill()
            })
            pen.beginPath()
            pen.ellipse(0, eyes + size * 0.2, size * 0.08, size * (0.015 + Math.min(level, 1) * 0.11), 0, 0, Math.PI * 2)
            pen.fill()
            pen.restore()
            if (!chosen) {return}
            pen.fillStyle = color
            pen.beginPath()
            pen.roundRect((track + 0.2) * column, height * 0.945, column * 0.6, height * 0.035, height * 0.017)
            pen.fill()
        })
    })
    const element: HTMLElement = <div className={className}>{canvas.element}</div>
    lifecycle.ownAll(
        project.floats(0, values => figures.forEach((figure, track) => {
            const [level, hits] = [values[track], values[Tracks + track]]
            figure.level = Math.max(level, figure.level * 0.85)
            if (figure.hits >= 0 && hits !== figure.hits) {
                figure.speed = 7
                figure.squash = 1
            }
            figure.hits = hits
        })),
        machine.changed.subscribe(() => {clock.dirty = true}),
        Events.subscribe(element, "pointerdown", (event: PointerEvent) => {
            event.preventDefault()
            const {left, width} = element.getBoundingClientRect()
            machine.selectTrack(Math.max(0, Math.min(Tracks - 1, Math.floor((event.clientX - left) / width * Tracks))))
        }),
        AnimationFrame.add(() => {
            const now = performance.now()
            const seconds = Math.min(0.05, (now - clock.last) / 1000)
            clock.last = now
            const moves = figures.some(({jump, speed, squash, level}) => jump > 0 || speed > 0 || squash > 0.01 || level > 1e-3)
            // at rest it is not drawn again
            if (!moves && !clock.dirty) {return}
            clock.dirty = moves
            figures.forEach(figure => {
                figure.jump = Math.min(1, figure.jump + figure.speed * seconds)
                figure.speed -= 36 * seconds
                figure.squash *= Math.exp(-seconds * 14)
                if (figure.jump > 0) {return}
                figure.jump = 0
                figure.speed = 0
            })
            canvas.update()
        })
    )
    return element
}
