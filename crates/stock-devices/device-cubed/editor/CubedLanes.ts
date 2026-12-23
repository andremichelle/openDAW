import {int} from "@opendaw/lib-std"
import {MidiKeys} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {StepView} from "../../step-machine/editor/StepStrip"
import {CubedPatterns} from "./CubedPatterns"
import {CubedStep} from "./CubedStep"

export type CubedLane = "active" | "accent" | "slide"

/** reads and writes the shown pattern a step at a time */
export namespace CubedLanes {
    export const read = (context: PluginEditorContext, step: int): CubedStep =>
        CubedStep.unpack(CubedPatterns.stepOf(context, CubedPatterns.current(context), step).getValue())

    /** `mark` starts an undo step */
    export const write = (context: PluginEditorContext, step: int, change: Partial<CubedStep>, mark: boolean): void =>
        context.edit(() => CubedPatterns.stepOf(context, CubedPatterns.current(context), step)
            .setValue(CubedStep.pack({...read(context, step), ...change})), mark)

    export const isBeyond = (context: PluginEditorContext, step: int): boolean =>
        step >= CubedPatterns.lengthOf(context, CubedPatterns.current(context)).getValue()

    export const view = (context: PluginEditorContext, step: int): StepView => {
        const {note, active, accent, slide} = read(context, step)
        return {on: active, accent, slide, beyond: isBeyond(context, step), label: active ? MidiKeys.toFullString(note) : String(step + 1)}
    }
}
