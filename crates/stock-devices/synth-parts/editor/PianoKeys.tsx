import css from "./PianoKeys.sass?inline"
import {clamp, DefaultObservableValue, int, isDefined, Terminable} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {PianoKeyboard} from "./PianoKeyboard"

const className = Html.adoptStyleSheet(css, "PianoKeys")

type Finger = { key: int, note: Terminable }

/** two octaves to play, every finger on its own, sliding plays the next key, further down is louder */
export namespace PianoKeys {
    const {Blacks, BlackHeight, Whites, isBlack, keyAt, whiteKey} = PianoKeyboard
    const Octaves: readonly [int, int] = [0, 6]

    /** `round` makes toy keys of them */
    export const create = ({lifecycle, project}: PluginEditorContext, round: boolean = false): HTMLElement => {
        const octave = lifecycle.own(new DefaultObservableValue<int>(3))
        const root = (): int => (octave.getValue() + 1) * 12
        const whites = Array.from({length: Whites}, (_, index): readonly [int, HTMLElement] => [whiteKey(index), <div className="white"/>])
        const blacks = Blacks.map(([key, right]): readonly [int, HTMLElement] => {
            const element: HTMLElement = <div className="black"/>
            element.style.setProperty("--at", String(right))
            return [key, element]
        })
        const keys = [...whites, ...blacks]
        const element: HTMLElement = <div className="keys">{keys.map(([_, key]) => key)}</div>
        const shown: HTMLElement = <span/>
        const light = () => keys.forEach(([key, element]) => element.classList.toggle("on", project.isNoteOn(root() + key)))
        const fingers = new Map<int, Finger>()
        const place = ({clientX, clientY}: PointerEvent): readonly [int, number] => {
            const {left, top, width, height} = element.getBoundingClientRect()
            const [x, y] = [(clientX - left) / width, clamp((clientY - top) / height, 0, 1)]
            const key = keyAt(x, y)
            return [root() + key, 0.5 + 0.5 * (isBlack(key) ? Math.min(y / BlackHeight, 1) : y)]
        }
        const end = ({pointerId}: PointerEvent) => {
            fingers.get(pointerId)?.note.terminate()
            fingers.delete(pointerId)
        }
        const shift = (sign: string, direction: int): HTMLElement => {
            const button: HTMLElement = <div className="shift">{sign}</div>
            lifecycle.own(Events.subscribe(button, "click", () => octave.setValue(clamp(octave.getValue() + direction, ...Octaves))))
            return button
        }
        lifecycle.ownAll(
            Events.subscribe(element, "pointerdown", (event: PointerEvent) => {
                if (event.button !== 0) {return}
                event.preventDefault()
                element.setPointerCapture(event.pointerId)
                const [key, velocity] = place(event)
                fingers.set(event.pointerId, {key, note: project.audition(key, velocity)})
            }),
            Events.subscribe(element, "pointermove", (event: PointerEvent) => {
                const finger = fingers.get(event.pointerId)
                if (!isDefined(finger)) {return}
                const [key, velocity] = place(event)
                if (key === finger.key) {return}
                // the new one first, so a single voice glides
                const note = project.audition(key, velocity)
                finger.note.terminate()
                finger.key = key
                finger.note = note
            }),
            Events.subscribe(element, "pointerup", end),
            Events.subscribe(element, "pointercancel", end),
            Terminable.create(() => fingers.forEach(({note}) => note.terminate())),
            project.subscribeToNotes(light),
            octave.catchupAndSubscribe(() => {
                shown.textContent = `C${octave.getValue()}`
                whites.forEach(([key, element]) => {element.textContent = key % 12 === 0 ? `C${octave.getValue() + key / 12}` : ""})
                light()
            })
        )
        return <div className={Html.buildClassList(className, round && "round")}><div className="octaves">{shift("+", 1)}{shown}{shift("–", -1)}</div>{element}</div>
    }
}
