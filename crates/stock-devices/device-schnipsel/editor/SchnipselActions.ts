import {int, isRecord} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {PianoRollButton} from "../../step-machine/editor/PianoRollButton"
import {SchnipselExamples} from "./SchnipselExamples"
import {SchnipselPattern} from "./SchnipselPattern"

type Copied = { readonly steps: ReadonlyArray<int>, readonly skipped: int, readonly motion: ReadonlyArray<int> }

// the Beats menu of Schnipsel
export namespace SchnipselActions {
    const Type = "schnipsel-pattern"
    const isWords = (value: unknown, length: int): boolean =>
        Array.isArray(value) && value.length === length && value.every(word => typeof word === "number")
    const isCopied = (value: unknown): value is Copied => isRecord(value) && isWords(value.steps, SchnipselPattern.Parts)
        && isWords(value.motion, SchnipselPattern.Moves) && typeof value.skipped === "number"

    export const pattern = (context: PluginEditorContext): PianoRollButton.Pattern => ({
        name: `Schnipsel ${SchnipselPattern.current(context) + 1}`, duration: SchnipselPattern.duration(context), notes: SchnipselPattern.notes(context),
        clear: () => SchnipselPattern.setSteps(context, SchnipselPattern.steps(context).map(() => 0))
    })

    export const entries = (context: PluginEditorContext): ReadonlyArray<PluginEditorContext.MenuEntry> => {
        const {ui, project, clipboard, edit} = context
        const exportTo = (target: "region" | "clip") => {
            const {name, duration, notes} = pattern(context)
            if (!project.exportNotes(name, duration, notes, target)) {
                ui.notify("The track has no note lane", "Warning")
            }
        }
        return [
            ...SchnipselExamples.map(example => ({
                label: example.name, action: () => edit(() => SchnipselPattern.apply(context, example))
            })),
            {
                label: "Copy", separatorBefore: true,
                action: () => clipboard.write(Type, {
                    steps: SchnipselPattern.steps(context), skipped: SchnipselPattern.skippedOf(context).getValue(), motion: SchnipselPattern.motion(context)
                })
            },
            {
                label: "Paste", selectable: clipboard.pastable(Type, isCopied),
                action: () => clipboard.paste(Type, isCopied, ({steps, skipped, motion}) => edit(() => {
                    SchnipselPattern.setSteps(context, steps)
                    SchnipselPattern.skippedOf(context).setValue(skipped)
                    SchnipselPattern.setMotion(context, motion)
                }))
            },
            {label: "Export to Note Region", separatorBefore: true, action: () => exportTo("region")},
            {label: "Export to Note Clip", action: () => exportTo("clip")}
        ]
    }
}
