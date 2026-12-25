import css from "./KlangkreisLake.sass?inline"
import {clamp, Exec, int, isDefined, Terminable} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {AnimationFrame, Events, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {NamedFrequencies} from "../../synth-parts/editor/NamedFrequencies"
import {KlangkreisFinger, KlangkreisMachine} from "./KlangkreisMachine"
import {KlangkreisPainter} from "./KlangkreisPainter"
import {KlangkreisStick} from "./KlangkreisStick"
import {KlangkreisVoices} from "./KlangkreisVoices"

const className = Html.adoptStyleSheet(css, "KlangkreisLake")

type Hand = { readonly release: Exec, readonly rim?: { readonly voice: int, readonly stick: KlangkreisStick, readonly finger: KlangkreisFinger } }

/**
 * The instruments on the water. The middle strikes, circling along the rim rubs and the stick goes on when
 * the finger lets go while it moves. A tap on the rim takes it away.
 */
export const KlangkreisLake = (context: PluginEditorContext, machine: KlangkreisMachine): HTMLElement => {
    const {lifecycle, project} = context
    const {All} = KlangkreisVoices
    const Rim = 0.64
    // beyond it a finger misses
    const Reach = 1.22
    const LeaveSpeed = 0.12
    const hands = new Map<int, Hand>()
    const levels = new Float32Array(All.length)
    const speeds = new Float32Array(All.length)
    const painter = new KlangkreisPainter()
    const clock = {last: performance.now()}
    const canvas = DefaultFactory.of(context).canvas(({context, width, height}) => painter.paint(context, width, height, {
        levels, speeds, selected: machine.voice.getValue(), hertz: voice => All[voice].pitched ? `${NamedFrequencies.print(machine.hertz(voice))} Hz` : "", seconds: clock.last / 1000,
        struck: voice => machine.struck(voice), sings: voice => machine.sings(voice),
        finger: voice => Array.from(hands.values()).find(({rim}) => rim?.voice === voice)?.rim?.stick.angle
    }))
    const element: HTMLElement = <div className={className}>{canvas.element}</div>
    const pointAt = ({clientX, clientY}: PointerEvent) => {
        const {left, top, width, height} = element.getBoundingClientRect()
        const {scale, x, y} = KlangkreisPainter.fit(width, height)
        return {x: (clientX - left - x) / scale, y: (clientY - top - y) / scale}
    }
    const touch = (voice: int, distance: number, x: number, y: number): Hand => {
        if (distance < Rim) {
            const note = machine.strike(voice, clamp(0.35 + distance / Rim * 0.6, 0, 1))
            return {release: () => note.terminate()}
        }
        const stick = new KlangkreisStick(x - All[voice].x, y - All[voice].y)
        const finger = machine.rub(voice)
        // a finger that came to rest first takes the stick with it
        const release = () => finger.leave(stick.isCircling && stick.speed > LeaveSpeed ? Math.round(stick.speed * 100) / 100 : 0)
        return {release, rim: {voice, stick, finger}}
    }
    const release = ({pointerId}: PointerEvent) => {
        const hand = hands.get(pointerId)
        hands.delete(pointerId)
        hand?.release()
    }
    lifecycle.ownAll(
        project.floats(1, values => {
            levels.set(values.subarray(0, All.length))
            speeds.set(values.subarray(All.length))
        }),
        Events.subscribe(element, "pointerdown", (event: PointerEvent) => {
            if (event.button !== 0) {return}
            event.preventDefault()
            const {x, y} = pointAt(event)
            const {voice, distance} = KlangkreisVoices.at(x, y)
            if (distance > Reach) {return}
            element.setPointerCapture(event.pointerId)
            hands.set(event.pointerId, touch(voice, distance, x, y))
        }),
        Events.subscribe(element, "pointermove", (event: PointerEvent) => {
            const rim = hands.get(event.pointerId)?.rim
            if (!isDefined(rim)) {return}
            const {x, y} = pointAt(event)
            rim.stick.move(x - All[rim.voice].x, y - All[rim.voice].y)
        }),
        Events.subscribe(element, "pointerup", release),
        Events.subscribe(element, "pointercancel", release),
        AnimationFrame.add(() => {
            const now = performance.now()
            const seconds = Math.min(0.1, (now - clock.last) / 1000)
            clock.last = now
            hands.forEach(({rim}) => {if (isDefined(rim)) {rim.finger.move(rim.stick.advance(seconds))}})
            canvas.update()
        }),
        // the lake goes, what sings stays
        Terminable.create(() => {
            hands.forEach(({rim}) => rim?.finger.end())
            hands.clear()
        })
    )
    return element
}
