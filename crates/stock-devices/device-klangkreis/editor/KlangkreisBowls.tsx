import css from "./KlangkreisBowls.sass?inline"
import {clamp, Exec, int, isDefined, Terminable} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {AnimationFrame, Events, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {KlangkreisMachine} from "./KlangkreisMachine"
import {KlangkreisPainter} from "./KlangkreisPainter"
import {KlangkreisStick} from "./KlangkreisStick"
import {KlangkreisVoices} from "./KlangkreisVoices"

const className = Html.adoptStyleSheet(css, "KlangkreisBowls")

type Hand = { readonly voice: int, readonly stick?: KlangkreisStick, readonly move?: (speed: number) => void, readonly end: Exec }

/** the bowls, gong and cymbals from above: the middle strikes, circling along the rim rubs, every finger on its own */
export const KlangkreisBowls = (context: PluginEditorContext, machine: KlangkreisMachine): HTMLElement => {
    const {lifecycle, project} = context
    const {All, Width, Height} = KlangkreisVoices
    const Rim = 0.64
    // beyond it a finger misses
    const Reach = 1.25
    const hands = new Map<int, Hand>()
    const levels = new Float32Array(All.length)
    const painter = new KlangkreisPainter()
    const clock = {last: performance.now(), awake: true}
    const canvas = DefaultFactory.of(context).canvas(({context, width, height}) => painter.paint(context, width, height, {
        levels, selected: machine.voice.getValue(), seconds: clock.last / 1000, struck: voice => machine.struck(voice),
        sticks: Array.from(hands.values()).flatMap(({voice, stick}) => isDefined(stick) ? [{voice, angle: stick.angle}] : [])
    }))
    const element: HTMLElement = <div className={className}>{canvas.element}</div>
    const pointAt = ({clientX, clientY}: PointerEvent) => {
        const {left, top, width, height} = element.getBoundingClientRect()
        const {scale, x, y} = KlangkreisPainter.fit(width, height)
        return {x: (clientX - left - x) / scale, y: (clientY - top - y) / scale}
    }
    const release = ({pointerId}: PointerEvent) => {
        hands.get(pointerId)?.end()
        hands.delete(pointerId)
    }
    lifecycle.ownAll(
        project.floats(1, values => levels.set(values)),
        machine.voice.subscribe(() => {clock.awake = true}),
        Events.subscribe(element, "pointerdown", (event: PointerEvent) => {
            if (event.button !== 0) {return}
            event.preventDefault()
            const {x, y} = pointAt(event)
            const {voice, distance} = KlangkreisVoices.at(x, y)
            if (distance > Reach || x < 0 || y < 0 || x > Width || y > Height) {return}
            element.setPointerCapture(event.pointerId)
            if (distance < Rim) {
                const note = machine.strike(voice, clamp(0.35 + distance / Rim * 0.6, 0, 1))
                hands.set(event.pointerId, {voice, end: () => note.terminate()})
            } else {
                const stick = new KlangkreisStick(x - All[voice].x, y - All[voice].y)
                hands.set(event.pointerId, {voice, stick, ...machine.rub(voice)})
            }
        }),
        Events.subscribe(element, "pointermove", (event: PointerEvent) => {
            const hand = hands.get(event.pointerId)
            if (!isDefined(hand)) {return}
            const {x, y} = pointAt(event)
            hand.stick?.move(x - All[hand.voice].x, y - All[hand.voice].y)
        }),
        Events.subscribe(element, "pointerup", release),
        Events.subscribe(element, "pointercancel", release),
        AnimationFrame.add(() => {
            const now = performance.now()
            const seconds = Math.min(0.1, (now - clock.last) / 1000)
            clock.last = now
            hands.forEach(({stick, move}) => {if (isDefined(stick)) {move?.(stick.advance(seconds))}})
            // rests while nothing sounds
            const awake = hands.size > 0 || levels.some(level => level > 0) || painter.isMoving(clock.last / 1000)
            if (awake || clock.awake) {canvas.update()}
            clock.awake = awake
        }),
        Terminable.create(() => {
            hands.forEach(({end}) => end())
            hands.clear()
        })
    )
    canvas.update()
    return element
}
