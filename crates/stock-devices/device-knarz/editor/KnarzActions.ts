import {int} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {PianoRollButton} from "../../step-machine/editor/PianoRollButton"
import {KnarzExamples} from "./KnarzExamples"
import {KnarzPattern} from "./KnarzPattern"

// the Lines menu of Knarz
export namespace KnarzActions {
    const Type = "knarz-pattern"
    const isWords = (value: unknown): value is ReadonlyArray<int> => Array.isArray(value)
        && value.length === KnarzPattern.Steps * KnarzPattern.Lanes && value.every(word => typeof word === "number")

    export const pattern = (context: PluginEditorContext): PianoRollButton.Pattern => ({
        name: `Knarz ${KnarzPattern.current(context) + 1}`, duration: KnarzPattern.Steps * KnarzPattern.StepPulses, notes: KnarzPattern.notes(context),
        clear: () => KnarzPattern.setAll(context, KnarzPattern.all(context).map(word => KnarzPattern.write(word, KnarzPattern.Bits.on, false)))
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
            ...KnarzExamples.map(example => ({
                label: example.name, action: () => edit(() => KnarzPattern.apply(context, example))
            })),
            {label: "Copy", separatorBefore: true, action: () => clipboard.write(Type, KnarzPattern.all(context))},
            {
                label: "Paste", selectable: clipboard.pastable(Type, isWords),
                action: () => clipboard.paste(Type, isWords, words => edit(() => KnarzPattern.setAll(context, words)))
            },
            {label: "Export to Note Region", separatorBefore: true, action: () => exportTo("region")},
            {label: "Export to Note Clip", action: () => exportTo("clip")}
        ]
    }
}
