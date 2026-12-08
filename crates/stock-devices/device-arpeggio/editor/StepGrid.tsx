import css from "./StepGrid.sass?inline"
import {clamp, DefaultObservableValue, int, isDefined, Lifecycle, Terminator} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {ArpeggioLanes} from "./ArpeggioLanes"

const className = Html.adoptStyleSheet(css, "ArpeggioStepGrid")

type Construct = {
    context: PluginEditorContext
    stepRange: DefaultObservableValue<int>
    lane: DefaultObservableValue<int>
}

const markOf = (spec: ArpeggioLanes.Spec): HTMLElement => {
    const mark: HTMLElement = <div className="mark"/>
    mark.style.bottom = `${spec.ratio(spec.mark ?? 0) * 100}%`
    return mark
}

// the 16 visible steps: index, playhead, kind and the chosen lane's values, painted by dragging
export const StepGrid = ({context, stepRange, lane}: Construct) => {
    const {fields, project} = context
    const lifecycle: Lifecycle = context.lifecycle
    const step = (list: string, index: int) => ArpeggioLanes.field(context, list, index)
    const patternLength = fields.number("patternLength")
    const element: HTMLElement = <div className={className}/>
    const inner = lifecycle.own(new Terminator())
    const rebuild = () => {
        inner.terminate()
        const base = stepRange.getValue() - 16
        const columns = Array.from({length: 16}, (_, column) => base + column)
        const kindOf = (index: int): int => step("stepKinds", index).getValue()
        const indexCells: ReadonlyArray<HTMLElement> = columns.map(index => {
            const cell: HTMLElement = <div className="index">{String(index + 1)}</div>
            const render = () => cell.classList.toggle("beyond", index >= patternLength.getValue())
            inner.own(patternLength.subscribe(render))
            render()
            return cell
        })
        const playCells: ReadonlyArray<HTMLElement> = columns.map(() => <div className="play"/>)
        inner.own(project.integers(0, array => {
            const playing = array[0]
            playCells.forEach((cell, column) => cell.classList.toggle("on", columns[column] === playing))
        }))
        const typeCells: ReadonlyArray<HTMLElement> = columns.map(index => {
            const cell: HTMLElement = <div className="type"><div className="glyph"/></div>
            const field = step("stepKinds", index)
            const render = () => {
                const kind = field.getValue()
                ArpeggioLanes.Kinds.forEach((name, kindIndex) => cell.classList.toggle(name, kindIndex === kind))
                cell.title = `Step ${index + 1}: ${ArpeggioLanes.KindLabels[kind]}`
            }
            inner.ownAll(field.subscribe(render), Events.subscribe(cell, "click", () =>
                context.edit(() => field.setValue((field.getValue() + 1) % ArpeggioLanes.Kinds.length))))
            render()
            return cell
        })
        const laneSpec = ArpeggioLanes.Values[lane.getValue()]
        const laneCells: ReadonlyArray<HTMLElement> = columns.map(index => {
            const fill: HTMLElement = <div className="fill"/>
            const text: HTMLElement = <div className="text"/>
            const cell: HTMLElement = (
                <div className={Html.buildClassList("lane", laneSpec.bipolar && "bipolar")}>
                    {laneSpec.bipolar || isDefined(laneSpec.mark) ? markOf(laneSpec) : false}
                    {fill}
                    {text}
                </div>
            )
            const field = step(laneSpec.list, index)
            const render = () => {
                const value = field.getValue()
                const ratio = laneSpec.ratio(value)
                const zero = laneSpec.bipolar ? laneSpec.ratio(0) : 0
                fill.style.bottom = `${Math.min(ratio, zero) * 100}%`
                fill.style.height = `${Math.abs(ratio - zero) * 100}%`
                text.textContent = laneSpec.discrete ? laneSpec.format(value) : ""
                const kind = kindOf(index)
                const inactive = kind === ArpeggioLanes.Rest || kind === ArpeggioLanes.Tie
                cell.classList.toggle("inactive", inactive)
                cell.title = inactive ? `Step ${index + 1}: ${ArpeggioLanes.KindLabels[kind]}` : `${laneSpec.label} ${laneSpec.format(value)}`
            }
            inner.ownAll(field.subscribe(render), step("stepKinds", index).subscribe(render))
            render()
            return cell
        })
        const laneLabels: HTMLElement = (
            <div className="lanes">
                {ArpeggioLanes.Values.map((spec, index) => (
                    <div className={Html.buildClassList("lane-label", index === lane.getValue() && "on")}
                         onclick={() => lane.setValue(index)}>{spec.label}</div>
                ))}
            </div>
        )
        const laneArea: HTMLElement = <div className="lane-area">{laneCells}</div>
        inner.own(Events.subscribe(laneArea, "pointerdown", (event: PointerEvent) => {
            if (!Events.isPrimaryButton(event)) {return}
            const gesture = {mark: true}
            const paint = (pointer: PointerEvent) => {
                const column = laneCells.findIndex(cell => {
                    const rect = cell.getBoundingClientRect()
                    return pointer.clientX >= rect.left - 1 && pointer.clientX <= rect.right + 1
                })
                if (column < 0) {return}
                const index = columns[column]
                const kind = kindOf(index)
                if (kind === ArpeggioLanes.Rest || kind === ArpeggioLanes.Tie) {return}
                const rect = laneCells[column].getBoundingClientRect()
                const ratio = clamp(1.0 - (pointer.clientY - rect.top) / rect.height, 0.0, 1.0)
                const value = laneSpec.fromRatio(ratio)
                const field = step(laneSpec.list, index)
                if (field.getValue() === value) {return}
                context.edit(() => field.setValue(value), gesture.mark)
                gesture.mark = false
            }
            paint(event)
            const move = Events.subscribe(window, "pointermove", (moveEvent: PointerEvent) => paint(moveEvent))
            const up = Events.subscribe(window, "pointerup", () => {
                move.terminate()
                up.terminate()
            })
        }))
        replaceChildren(element,
            <div className="corner"/>, ...indexCells,
            <div className="corner"/>, ...playCells,
            <div className="corner"/>, ...typeCells,
            laneLabels, laneArea)
    }
    lifecycle.ownAll(stepRange.subscribe(rebuild), lane.subscribe(rebuild))
    rebuild()
    return element
}
