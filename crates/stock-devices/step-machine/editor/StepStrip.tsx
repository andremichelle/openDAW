import css from "./StepStrip.sass?inline"
import {clamp, Func, int, isDefined, Option, Provider, Terminator} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Dragging, Html} from "@opendaw/lib-dom"

const className = Html.adoptStyleSheet(css, "StepStrip")

export type StepView = {
    readonly on: boolean
    readonly accent?: boolean
    readonly slide?: boolean
    readonly beyond: boolean
    readonly label: string
}

export type StepStrip = {
    readonly element: HTMLElement
    readonly update: () => void
    /** lights the playing column, any other number none */
    readonly play: (column: int) => void
}

type Construct = {
    lifecycle: Terminator
    view: Func<int, StepView>
    /** what a tap toggles */
    isSet: Func<int, boolean>
    /** `first` starts an undo step */
    set: (column: int, value: boolean, first: boolean) => void
    /** makes dragging up and down change a step by semitones */
    pitch?: { readonly isEnabled: Provider<boolean>, readonly get: Func<int, int>, readonly set: (column: int, note: int, first: boolean) => void }
    slim?: boolean
}

const Columns = 16
const PixelsPerSemitone = 12

/** sixteen step keys: a tap toggles one, dragging along them paints */
export namespace StepStrips {
    export const columnAt = (element: HTMLElement, clientX: number): int => {
        const {left, width} = element.getBoundingClientRect()
        return clamp(Math.floor((clientX - left) / width * Columns), 0, Columns - 1)
    }

    export const create = ({lifecycle, view, isSet, set, pitch, slim}: Construct): StepStrip => {
        const lights = Array.from({length: Columns}, (): HTMLElement => <div className="light"/>)
        const labels = Array.from({length: Columns}, (): HTMLElement => <span/>)
        const cells = lights.map((light, column): HTMLElement => (
            <div className={Html.buildClassList("step", column % 4 === 0 && "beat")}>{light}{labels[column]}</div>
        ))
        const element: HTMLElement = <div className={Html.buildClassList(className, slim === true && "slim")}>{cells}</div>
        const update = () => cells.forEach((cell, column) => {
            const {on, accent, slide, beyond, label} = view(column)
            cell.classList.toggle("on", on)
            cell.classList.toggle("accent", accent === true)
            cell.classList.toggle("slide", slide === true)
            cell.classList.toggle("beyond", beyond)
            labels[column].textContent = label
        })
        lifecycle.own(Dragging.attach(element, ({clientX: startX, clientY: startY}) => {
            const start = columnAt(element, startX)
            const value = !isSet(start)
            const painted = new Set<int>()
            const note = {start: pitch?.get(start) ?? 0, last: pitch?.get(start) ?? 0, dragging: false}
            const paint = (column: int) => {
                if (painted.has(column)) {return}
                set(column, value, painted.size === 0)
                painted.add(column)
            }
            const pitched = isDefined(pitch) && pitch.isEnabled() ? pitch : undefined
            if (!isDefined(pitched)) {paint(start)}
            return Option.wrap({
                update: ({clientX, clientY}: Dragging.Event) => {
                    const column = columnAt(element, clientX)
                    const semitones = Math.trunc((startY - clientY) / PixelsPerSemitone)
                    if (isDefined(pitched) && painted.size === 0 && (note.dragging || (semitones !== 0 && column === start))) {
                        const next = clamp(note.start + semitones, 0, 127)
                        if (next !== note.last) {
                            pitched.set(start, next, !note.dragging)
                            note.last = next
                        }
                        note.dragging = true
                    } else if (column !== start || painted.size > 0) {
                        paint(start)
                        // a fast stroke skips columns
                        const last = Array.from(painted).pop() ?? start
                        const direction = Math.sign(column - last)
                        for (let index = last; index !== column; index += direction) {paint(index + direction)}
                    }
                },
                approve: () => {if (!note.dragging) {paint(start)}}
            })
        }))
        return {
            element, update,
            play: column => cells.forEach((cell, index) => cell.classList.toggle("playing", index === column))
        }
    }

    /** runs `bind` with a lifecycle of its own, again whenever `rebind` is called */
    export const rebinding = (lifecycle: Terminator, bind: Func<Terminator, void>): Provider<void> => {
        const inner = lifecycle.own(new Terminator())
        return () => {
            inner.terminate()
            bind(inner)
        }
    }
}
