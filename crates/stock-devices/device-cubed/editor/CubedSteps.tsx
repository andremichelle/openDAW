import {int, ObservableValue, Terminable, Terminator} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {StepStrip, StepStrips} from "../../step-machine/editor/StepStrip"
import {CubedLane, CubedLanes} from "./CubedLanes"
import {CubedPatterns} from "./CubedPatterns"

// the shown steps follow the pattern, the range and every edit
export namespace CubedSteps {
    export const baseOf = (stepRange: ObservableValue<int>): int => stepRange.getValue() - 16

    /** calls `update` whenever a shown step or the length changes */
    export const observe = (context: PluginEditorContext, stepRange: ObservableValue<int>, update: () => void): Terminable => {
        const lifecycle = new Terminator()
        const bind = StepStrips.rebinding(lifecycle, inner => {
            const pattern = CubedPatterns.current(context)
            inner.own(CubedPatterns.lengthOf(context, pattern).subscribe(update))
            Array.from({length: 16}, (_, column) =>
                inner.own(CubedPatterns.stepOf(context, pattern, baseOf(stepRange) + column).subscribe(update)))
            update()
        })
        lifecycle.ownAll(context.fields.number("patternIndex").catchupAndSubscribe(bind), stepRange.subscribe(bind))
        return lifecycle
    }

    /** the keys of the lane `lane` names, dragging changes the notes of the note lane */
    export const strip = (context: PluginEditorContext, stepRange: ObservableValue<int>, lane: ObservableValue<CubedLane>): StepStrip => {
        const {lifecycle, project} = context
        const step = (column: int) => baseOf(stepRange) + column
        const strip = StepStrips.create({
            lifecycle: lifecycle.own(new Terminator()),
            view: column => CubedLanes.view(context, step(column)),
            isSet: column => CubedLanes.read(context, step(column))[lane.getValue()],
            set: (column, value, first) => CubedLanes.write(context, step(column), {[lane.getValue()]: value}, first),
            pitch: {
                isEnabled: () => lane.getValue() === "active",
                get: column => CubedLanes.read(context, step(column)).note,
                set: (column, note, first) => CubedLanes.write(context, step(column), {note, active: true}, first)
            }
        })
        lifecycle.ownAll(
            observe(context, stepRange, strip.update),
            project.integers(0, ([playing]) => strip.play(playing - baseOf(stepRange))))
        return strip
    }

    /** one flag of every shown step as a slim row */
    export const flags = (context: PluginEditorContext, stepRange: ObservableValue<int>, lane: "accent" | "slide"): HTMLElement => {
        const {lifecycle} = context
        const step = (column: int) => baseOf(stepRange) + column
        const isSet = (column: int) => CubedLanes.read(context, step(column))[lane]
        const strip = StepStrips.create({
            lifecycle: lifecycle.own(new Terminator()), slim: true, isSet,
            view: column => ({on: isSet(column), accent: lane === "accent", beyond: CubedLanes.isBeyond(context, step(column)), label: ""}),
            set: (column, value, first) => CubedLanes.write(context, step(column), {[lane]: value}, first)
        })
        lifecycle.own(observe(context, stepRange, strip.update))
        return strip.element
    }
}
