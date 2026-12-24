import {int} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {KlangkreisExamples} from "./KlangkreisExamples"
import {KlangkreisPattern} from "./KlangkreisPattern"

// the menu of ready made sequences
export namespace KlangkreisActions {
    const Type = "klangkreis-pattern"
    const isWords = (value: unknown): value is ReadonlyArray<int> =>
        Array.isArray(value) && value.length === KlangkreisPattern.Steps && value.every(word => typeof word === "number")

    export const entries = (context: PluginEditorContext): ReadonlyArray<PluginEditorContext.MenuEntry> => {
        const {ui, project, clipboard, edit} = context
        const exportTo = (target: "region" | "clip") => {
            const active = KlangkreisPattern.read(context).filter(word => !KlangkreisPattern.has(word, KlangkreisPattern.Skipped)).length
            const duration = active * KlangkreisPattern.stepPulses(context)
            if (!project.exportNotes(`Klangkreis ${KlangkreisPattern.current(context) + 1}`, duration, KlangkreisPattern.notes(context), target)) {
                ui.notify("The track has no note lane", "Warning")
            }
        }
        return [
            ...KlangkreisExamples.map(example => ({
                label: example.name, action: () => edit(() => KlangkreisPattern.apply(context, example))
            })),
            {label: "Copy", separatorBefore: true, action: () => clipboard.write(Type, KlangkreisPattern.read(context))},
            {
                label: "Paste", selectable: clipboard.pastable(Type, isWords),
                action: () => clipboard.paste(Type, isWords, words => edit(() => KlangkreisPattern.store(context, words)))
            },
            {label: "Export to Note Region", separatorBefore: true, action: () => exportTo("region")},
            {label: "Export to Note Clip", action: () => exportTo("clip")}
        ]
    }
}
