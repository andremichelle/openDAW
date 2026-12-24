import css from "./NoteRaster.sass?inline"
import {clamp, DefaultObservableValue, int, ObservableValue, Option} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Dragging, Events, Html} from "@opendaw/lib-dom"
import {MidiKeys} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {StepStrips} from "../../step-machine/editor/StepStrip"
import {CubedLanes} from "./CubedLanes"
import {CubedSteps} from "./CubedSteps"

const className = Html.adoptStyleSheet(css, "CubedNoteRaster")

type Construct = {
    context: PluginEditorContext
    stepRange: ObservableValue<int>
    /** the lowest key shown */
    lowest: DefaultObservableValue<int>
}

const Rows = 13
const AuditionPulses = 240

const isBlack = (row: int): boolean => [1, 3, 6, 8, 10].includes(row % 12)

// an octave of keys against sixteen steps: a tap sets or clears a note, dragging draws
export const NoteRaster = ({context, stepRange, lowest}: Construct) => {
    const {lifecycle, project} = context
    const rows = Array.from({length: Rows}, (_, index) => Rows - 1 - index)
    const step = (column: int) => CubedSteps.baseOf(stepRange) + column
    const numbers = Array.from({length: 16}, (): HTMLElement => <div className="number"/>)
    const keys = rows.map((row): HTMLElement => {
        const key: HTMLElement = <div className={Html.buildClassList("key", isBlack(row) && "black", row % 12 === 0 && "root")}/>
        lifecycle.own(Events.subscribe(key, "pointerdown", () => {project.audition(lowest.getValue() + row, 0.7, AuditionPulses)}))
        return key
    })
    const cells = rows.map(row => Array.from({length: 16}, (_, column): HTMLElement =>
        <div className={Html.buildClassList("cell", isBlack(row) && "black", column % 4 === 0 && "beat")}/>))
    const notes: HTMLElement = <div className="notes">{cells.flat()}</div>
    const update = () => {
        rows.forEach((row, index) => keys[index].textContent = MidiKeys.toFullString(lowest.getValue() + row))
        numbers.forEach((number, column) => {
            const {note, active, accent, slide} = CubedLanes.read(context, step(column))
            const row = note - lowest.getValue()
            const hidden = active && (row < 0 || row >= Rows)
            const beyond = CubedLanes.isBeyond(context, step(column))
            number.textContent = `${step(column) + 1}${hidden ? row < 0 ? " ▼" : " ▲" : ""}`
            number.classList.toggle("hidden-note", hidden)
            cells.forEach((line, index) => {
                const {classList} = line[column]
                const on = active && rows[index] === row
                classList.toggle("on", on)
                classList.toggle("accent", on && accent)
                classList.toggle("slide", on && slide)
                classList.toggle("beyond", beyond)
            })
        })
    }
    const noteAt = (clientY: number): int => {
        const {top, height} = notes.getBoundingClientRect()
        return lowest.getValue() + Rows - 1 - clamp(Math.floor((clientY - top) / height * Rows), 0, Rows - 1)
    }
    lifecycle.ownAll(
        lowest.subscribe(update),
        CubedSteps.observe(context, stepRange, update),
        project.integers(0, ([playing]) => numbers
            .forEach((number, column) => number.classList.toggle("playing", step(column) === playing))),
        Dragging.attach(notes, event => {
            const first = CubedLanes.read(context, step(StepStrips.columnAt(notes, event.clientX)))
            const erasing = first.active && first.note === noteAt(event.clientY)
            const drawing = {started: false}
            return Option.wrap({
                update: ({clientX, clientY}: Dragging.Event) => {
                    const target = step(StepStrips.columnAt(notes, clientX))
                    const note = noteAt(clientY)
                    const current = CubedLanes.read(context, target)
                    if (erasing ? !current.active : current.active && current.note === note) {return}
                    CubedLanes.write(context, target, erasing ? {active: false} : {note, active: true}, !drawing.started)
                    drawing.started = true
                }
            })
        }, {immediate: true}))
    return (
        <div className={className}>
            <div className="label">Step</div>
            <div className="numbers">{numbers}</div>
            <div className="keys">{keys}</div>
            {notes}
            <div className="label">Accent</div>
            {CubedSteps.flags(context, stepRange, "accent")}
            <div className="label">Slide</div>
            {CubedSteps.flags(context, stepRange, "slide")}
        </div>
    )
}
