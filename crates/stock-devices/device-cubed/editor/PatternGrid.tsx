import css from "./PatternGrid.sass?inline"
import {clamp, EmptyExec, int, ObservableValue, Procedure, Terminator} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import {MidiKeys} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {CubedPatternData} from "./CubedPatternData"
import {CubedPatterns} from "./CubedPatterns"
import {CubedStep} from "./CubedStep"

const className = Html.adoptStyleSheet(css, "CubedPatternGrid")

type Construct = {
    context: PluginEditorContext
    stepRange: ObservableValue<int>
}

// the sixteen steps of the shown range: index, play position, note, mode, slide and accent
export const PatternGrid = ({context, stepRange}: Construct) => {
    const {lifecycle, fields, ui, project} = context
    const element: HTMLElement = <div className={className}/>
    const inner = lifecycle.own(new Terminator())
    const rebuild = () => {
        inner.terminate()
        const pattern = CubedPatterns.current(context)
        const length = CubedPatterns.lengthOf(context, pattern)
        const base = (Math.floor(stepRange.getValue() / 16) - 1) * 16
        const field = (absIndex: int) => CubedPatterns.stepOf(context, pattern, absIndex)
        const readStep = (absIndex: int): CubedStep => CubedStep.unpack(field(absIndex).getValue())
        const writeStep = (absIndex: int, mutate: Procedure<CubedStep>) => context.edit(() => {
            const step = readStep(absIndex)
            mutate(step)
            field(absIndex).setValue(CubedStep.pack(step))
        })
        const onChange = (absIndex: int, observer: () => void) => inner.own(field(absIndex).subscribe(observer))
        const noteCell = (absIndex: int): HTMLElement => {
            const cell: HTMLElement = <div className="cell note"/>
            const render = () => cell.textContent = MidiKeys.toFullString(readStep(absIndex).note)
            onChange(absIndex, render)
            render()
            inner.ownAll(
                Events.subscribe(cell, "pointerdown", (event: PointerEvent) => {
                    if (!Events.isPrimaryButton(event)) {return}
                    const startY = event.clientY
                    const startNote = readStep(absIndex).note
                    const last = {note: startNote}
                    const move = Events.subscribe(window, "pointermove", (moveEvent: PointerEvent) => {
                        const note = clamp(startNote + Math.round((startY - moveEvent.clientY) / 4), 0, 127)
                        if (note !== last.note) {
                            last.note = note
                            writeStep(absIndex, step => step.note = note)
                        }
                    })
                    const up = Events.subscribe(window, "pointerup", () => {
                        move.terminate()
                        up.terminate()
                    })
                }),
                Events.subscribeDblDwn(cell, () => ui.floatingInput(cell, MidiKeys.toFullString(readStep(absIndex).note))
                    .then(text => CubedPatternData.parseNote(text).ifSome(note => writeStep(absIndex, step => step.note = note)),
                        EmptyExec))
            )
            return cell
        }
        const toggleCell = (absIndex: int, key: "active" | "slide" | "accent"): HTMLElement => {
            const cell: HTMLElement = (
                <div className={`cell toggle ${key}`}>
                    <div className="square"/>
                </div>
            )
            const render = () => cell.classList.toggle("on", readStep(absIndex)[key])
            onChange(absIndex, render)
            render()
            inner.own(Events.subscribe(cell, "click", () => writeStep(absIndex, step => step[key] = !step[key])))
            return cell
        }
        const indexCell = (column: int): HTMLElement => {
            const stepNumber = base + column + 1
            const cell: HTMLElement = <div className="index">{String(stepNumber)}</div>
            const render = () => cell.classList.toggle("beyond", stepNumber > length.getValue())
            inner.own(length.subscribe(render))
            render()
            return cell
        }
        const row = (label: string, cell: (absIndex: int) => HTMLElement): ReadonlyArray<HTMLElement> => [
            <div className="header">{label}</div>,
            ...Array.from({length: 16}, (_, column) => cell(base + column))
        ]
        const playCells: ReadonlyArray<HTMLElement> = Array.from({length: 16}, () => <div className="play"/>)
        inner.own(project.integers(0, array => {
            const step = array[0]
            playCells.forEach((cell, column) => cell.classList.toggle("on", base + column === step))
        }))
        replaceChildren(element,
            <div className="corner"/>,
            ...Array.from({length: 16}, (_, column) => indexCell(column)),
            <div className="corner"/>,
            ...playCells,
            ...row("Note", noteCell),
            ...row("Mode", index => toggleCell(index, "active")),
            ...row("Slide", index => toggleCell(index, "slide")),
            ...row("Accent", index => toggleCell(index, "accent")))
    }
    lifecycle.ownAll(
        fields.number("patternIndex").catchupAndSubscribe(rebuild),
        stepRange.subscribe(rebuild))
    return element
}
