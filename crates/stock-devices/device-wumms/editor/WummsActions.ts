import {int, isRecord} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {PianoRollButton} from "../../step-machine/editor/PianoRollButton"
import {WummsExamples} from "./WummsExamples"
import {WummsPattern} from "./WummsPattern"

type Copied = { readonly steps: ReadonlyArray<int>, readonly motion: ReadonlyArray<int> }

// the Beats menu of Wumms
export namespace WummsActions {
    const Type = "wumms-pattern"
    const isWords = (value: unknown, length: int): boolean =>
        Array.isArray(value) && value.length === length && value.every(word => typeof word === "number")
    const isCopied = (value: unknown): value is Copied => isRecord(value) && isWords(value.steps, WummsPattern.Steps)
        && isWords(value.motion, WummsPattern.Steps * WummsPattern.Groups)

    export const pattern = (context: PluginEditorContext): PianoRollButton.Pattern => {
        const words = WummsPattern.words(context)
        const {on, skipped} = WummsPattern.Bits
        return {
            name: `Wumms ${WummsPattern.current(context) + 1}`, notes: WummsPattern.notes(context),
            duration: words.filter(word => !WummsPattern.has(word, skipped)).length * WummsPattern.StepPulses,
            clear: () => WummsPattern.setWords(context, words.map(word => WummsPattern.write(word, on, false)))
        }
    }

    export const entries = (context: PluginEditorContext): ReadonlyArray<PluginEditorContext.MenuEntry> => {
        const {ui, project, clipboard, edit} = context
        const exportTo = (target: "region" | "clip") => {
            const {name, duration, notes} = pattern(context)
            if (!project.exportNotes(name, duration, notes, target)) {
                ui.notify("The track has no note lane", "Warning")
            }
        }
        return [
            ...WummsExamples.map(example => ({
                label: example.name, action: () => edit(() => WummsPattern.apply(context, example))
            })),
            {
                label: "Copy", separatorBefore: true,
                action: () => clipboard.write(Type, {steps: WummsPattern.words(context), motion: WummsPattern.motion(context)})
            },
            {
                label: "Paste", selectable: clipboard.pastable(Type, isCopied),
                action: () => clipboard.paste(Type, isCopied, ({steps, motion}) => edit(() => {
                    WummsPattern.setWords(context, steps)
                    WummsPattern.setMotion(context, motion)
                }))
            },
            {label: "Export to Note Region", separatorBefore: true, action: () => exportTo("region")},
            {label: "Export to Note Clip", action: () => exportTo("clip")}
        ]
    }
}
