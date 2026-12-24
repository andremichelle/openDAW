import css from "./MachineKeys.sass?inline"
import {clamp, Func, int, isDefined, Lifecycle} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"

const className = Html.adoptStyleSheet(css, "MachineKeys")

export type KeyView = {
    readonly lit: boolean
    readonly selected?: boolean
    readonly dim?: boolean
    readonly text: string
}

/** one finger on the keys */
export type KeyTouch = {
    /** the finger slid onto another key */
    readonly enter?: (column: int) => void
    /** semitones the finger moved up from where it started, while it stays on its key */
    readonly lift?: (semitones: int) => void
    readonly end?: () => void
}

export type MachineKeys = {
    readonly element: HTMLElement
    readonly update: () => void
    /** lights the lamp under the playing key, any other number none */
    readonly play: (column: int) => void
}

type Construct = {
    lifecycle: Lifecycle
    /** the second function printed on each key */
    prints: ReadonlyArray<string>
    /** the headings under the keys and how many keys each covers, without a text it is a gap */
    legends: ReadonlyArray<readonly [text: string, columns: int]>
    /** whether the second function of a key is on, its lamp under the keys shows it */
    active: Func<int, boolean>
    /** every key black, four and four, instead of a piano's */
    dark?: boolean
    view: Func<int, KeyView>
    press: Func<int, KeyTouch>
}

type Finger = { readonly touch: KeyTouch, readonly startX: number, readonly startY: number, column: int, moved: boolean, semitones: int }

/** the sixteen touch keys of a machine, every finger plays on its own */
export namespace MachineKeysFactory {
    const Columns = 16
    const PixelsPerSemitone = 12
    // the black keys from A on
    const Black: ReadonlyArray<int> = [1, 4, 6, 9, 11, 13]

    export const create = ({lifecycle, prints, legends, active, dark, view, press}: Construct): MachineKeys => {
        const texts = prints.map((): HTMLElement => <span className="text"/>)
        const cells = prints.map((print, column): HTMLElement => (
            <div className={Html.buildClassList("key", (dark === true || Black.includes(column)) && "black",
                dark === true && column % 4 === 0 && column > 0 && "first")}>
                <div className="led"/>
                {texts[column]}
                <span className="print">{print}</span>
            </div>
        ))
        const lamps = prints.map((): HTMLElement => <div className="lamp"/>)
        const row: HTMLElement = <div className="row">{cells}</div>
        const element: HTMLElement = (
            <div className={className}>
                {row}
                <div className="legends">
                    {legends.map(([text, columns]) => (
                        <span className={Html.buildClassList(`span-${columns}`, text === "" && "gap")}>{text}</span>
                    ))}
                </div>
                <div className="lamps">{lamps.map(lamp => <div>{lamp}</div>)}</div>
            </div>
        )
        const update = () => cells.forEach((cell, column) => {
            const {lit, selected, dim, text} = view(column)
            cell.classList.toggle("lit", lit)
            cell.classList.toggle("selected", selected === true)
            cell.classList.toggle("dim", dim === true)
            texts[column].textContent = text
            lamps[column].classList.toggle("active", active(column))
        })
        const fingers = new Map<number, Finger>()
        const columnAt = (clientX: number): int => {
            const {left, width} = row.getBoundingClientRect()
            return clamp(Math.floor((clientX - left) / width * Columns), 0, Columns - 1)
        }
        const end = ({pointerId}: PointerEvent) => {
            const finger = fingers.get(pointerId)
            if (!isDefined(finger)) {return}
            fingers.delete(pointerId)
            finger.touch.end?.()
        }
        lifecycle.ownAll(
            Events.subscribe(row, "pointerdown", (event: PointerEvent) => {
                if (event.button !== 0) {return}
                event.preventDefault()
                row.setPointerCapture(event.pointerId)
                const column = columnAt(event.clientX)
                fingers.set(event.pointerId, {touch: press(column), startX: event.clientX, startY: event.clientY, column, moved: false, semitones: 0})
            }),
            Events.subscribe(row, "pointermove", (event: PointerEvent) => {
                const finger = fingers.get(event.pointerId)
                if (!isDefined(finger)) {return}
                const column = columnAt(event.clientX)
                const semitones = Math.trunc((finger.startY - event.clientY) / PixelsPerSemitone)
                // the first direction decides between a new pitch and a stroke
                const vertical = finger.semitones !== 0 || Math.abs(event.clientY - finger.startY) > Math.abs(event.clientX - finger.startX)
                if (isDefined(finger.touch.lift) && !finger.moved && vertical && semitones !== finger.semitones) {
                    finger.semitones = semitones
                    finger.touch.lift(semitones)
                } else if (column !== finger.column && finger.semitones === 0) {
                    // a fast stroke skips keys
                    const direction = Math.sign(column - finger.column)
                    while (finger.column !== column) {
                        finger.column += direction
                        finger.touch.enter?.(finger.column)
                    }
                    finger.moved = true
                }
            }),
            Events.subscribe(row, "pointerup", end),
            Events.subscribe(row, "pointercancel", end),
            {terminate: () => {
                fingers.forEach(({touch}) => touch.end?.())
                fingers.clear()
            }}
        )
        return {
            element, update,
            play: column => lamps.forEach((lamp, index) => lamp.classList.toggle("playing", index === column))
        }
    }
}
