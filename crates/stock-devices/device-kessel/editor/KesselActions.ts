import {int, isRecord} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {PianoRollButton} from "../../step-machine/editor/PianoRollButton"
import {KesselPattern} from "./KesselPattern"
import {KesselVoices} from "./KesselVoices"

type Copied = { readonly length: int, readonly steps: ReadonlyArray<int> }

// the Pattern menu of Kessel
export namespace KesselActions {
    const Type = "kessel-pattern"
    const isCopied = (value: unknown): value is Copied => isRecord(value) && typeof value.length === "number"
        && Array.isArray(value.steps) && value.steps.every(step => typeof step === "number")

    export const pattern = (context: PluginEditorContext): PianoRollButton.Pattern => {
        const length = KesselPattern.lengthOf(context).getValue()
        return {
            name: `Kessel ${KesselPattern.current(context) + 1}`, duration: length * KesselPattern.StepPulses, notes: KesselPattern.notes(context),
            clear: () => KesselPattern.replace(context, [], length)
        }
    }

    export const entries = (context: PluginEditorContext, lane: int): ReadonlyArray<PluginEditorContext.MenuEntry> => {
        const {ui, project, clipboard} = context
        const exportTo = (target: "region" | "clip") => {
            const {name, duration, notes} = pattern(context)
            if (!project.exportNotes(name, duration, notes, target)) {ui.notify("The track has no note lane", "Warning")}
        }
        const laneName = lane === KesselVoices.Accent ? "Accent" : KesselVoices.All[lane].name
        return [
            {
                label: "Example Beats", children: () => KesselPattern.Examples.map(example => ({
                    label: example.name, action: () => context.edit(() => KesselPattern.replace(context, KesselPattern.parse(example), 16))
                }))
            },
            {
                label: "Copy Pattern", separatorBefore: true, action: () => clipboard.write(Type, {
                    length: KesselPattern.lengthOf(context).getValue(), steps: KesselPattern.words(context)
                })
            },
            {
                label: "Paste Pattern", selectable: clipboard.pastable(Type, isCopied),
                action: () => clipboard.paste(Type, isCopied, ({length, steps}) =>
                    context.edit(() => KesselPattern.replace(context, steps, length)))
            },
            {
                label: `Clear ${laneName}`, separatorBefore: true, action: () => context.edit(() =>
                    KesselPattern.words(context).forEach((word, step) =>
                        KesselPattern.stepOf(context, step).setValue(KesselPattern.write(word, lane, false))))
            },
            {
                label: "Clear Pattern",
                action: () => context.edit(() => KesselPattern.replace(context, [], KesselPattern.lengthOf(context).getValue()))
            },
            {label: "Export to Note Region", separatorBefore: true, action: () => exportTo("region")},
            {label: "Export to Note Clip", action: () => exportTo("clip")}
        ]
    }
}
