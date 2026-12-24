import {ByteArrayInput, ByteArrayOutput, clamp, EmptyExec, Errors, Func, Option, tryCatch} from "@opendaw/lib-std"
import {Clipboard} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {PianoRollButton} from "../../step-machine/editor/PianoRollButton"
import {AblPattern} from "./AblPattern"
import {CubedPatternData} from "./CubedPatternData"
import {CubedPatternNotes} from "./CubedPatternNotes"
import {CubedPatternTransform} from "./CubedPatternTransform"
import {CubedPatterns} from "./CubedPatterns"
import {CubedStep} from "./CubedStep"

// the Pattern menu of Cubed: edits, export and import, the clipboard and ABL patterns; `origin` places the notifications
export namespace CubedActions {
    type Entry = PluginEditorContext.MenuEntry

    const encode = ({length, steps}: CubedPatternData): ArrayBufferLike => {
        const output = ByteArrayOutput.create()
        output.writeInt(length)
        output.writeInt(steps.length)
        steps.forEach(step => output.writeInt(CubedStep.pack(step)))
        return output.toArrayBuffer()
    }

    const decode = (buffer: ArrayBufferLike): Option<CubedPatternData> => Option.tryCatch(() => {
        const input = new ByteArrayInput(buffer)
        const length = input.readInt()
        const count = clamp(input.readInt(), 0, CubedPatternData.MaxSteps)
        const steps = Array.from({length: count}, () => CubedStep.unpack(input.readInt()))
        return {length, steps}
    }).flatMap(({length, steps}) => steps.length === 0
        ? Option.None
        : Option.wrap({length: clamp(length, 1, steps.length), steps}))

    export const pattern = (context: PluginEditorContext): PianoRollButton.Pattern => {
        const data = CubedPatterns.read(context)
        return {
            name: `Pattern ${CubedPatterns.current(context) + 1}`, duration: CubedPatternNotes.durationOf(data), notes: CubedPatternNotes.toNotes(data),
            clear: () => CubedPatterns.clear(context)
        }
    }

    export const entries = (context: PluginEditorContext, origin: HTMLElement): ReadonlyArray<Entry> => {
        const {ui, project, clipboard} = context
        const notify = (message: string, icon: string): void => ui.notify(message, icon, origin)
        const apply = (data: Option<CubedPatternData>, failure: string): void => {
            if (data.isEmpty()) {
                notify(failure, "Warning")
                return
            }
            context.edit(() => CubedPatterns.write(context, data.unwrap()))
            notify("Pattern pasted", "Paste")
        }
        const transform = (procedure: Func<CubedPatternData, Option<CubedPatternData>>, refusal: string): void => {
            const result = {done: true}
            context.edit(() => result.done = CubedPatterns.transform(context, procedure))
            if (!result.done) {notify(refusal, "Warning")}
        }
        const invert = (): void => {
            ui.floatingInput(origin, "60").then(value => CubedPatternData.parseNote(value).match({
                none: () => notify(`Not a note: ${value}`, "Warning"),
                some: pivot => transform(data => CubedPatternTransform.invert(data, pivot),
                    "Inverting would move notes out of the MIDI range")
            }), EmptyExec)
        }
        const exportTo = (target: "region" | "clip"): void => {
            const {name, duration, notes} = pattern(context)
            if (!project.exportNotes(name, duration, notes, target)) {
                notify("The track has no note lane", "Warning")
            }
        }
        const importSelected = (): void => project.selectedNotes().ifSome(({kind, duration, notes}) => {
            transform(data => Option.wrap(CubedPatternNotes.fromNotes(notes, duration, data)), "")
            notify(`${kind === "region" ? "Region" : "Clip"} imported`, "Cube")
        })
        const loadAbl = (): void => {
            context.services.openFiles({types: [{description: "AudioRealism ABL pattern", accept: {"text/plain": [".pat"]}}]})
                .then(async ([file]) => {
                    const text = new TextDecoder().decode(new Uint8Array(await file.arrayBuffer()))
                    const parsed = tryCatch(() => AblPattern.parse(text))
                    if (parsed.status === "failure" || parsed.value.steps.length === 0) {
                        notify(`Not a readable ABL pattern: ${file.name}`, "Warning")
                        return
                    }
                    context.edit(() => CubedPatterns.write(context, parsed.value))
                    notify(`Loaded ${file.name}`, "Cube")
                }, (error: unknown) => {if (!Errors.isAbort(error)) {notify(String(error), "Warning")}})
        }
        return [
            {label: "Octave Up", action: () => transform(data => CubedPatternTransform.transpose(data, 12), "Notes would leave the MIDI range")},
            {label: "Octave Down", action: () => transform(data => CubedPatternTransform.transpose(data, -12), "Notes would leave the MIDI range")},
            {
                label: "Double", selectable: CubedPatterns.read(context).length < CubedPatternData.MaxSteps,
                action: () => transform(data => Option.wrap(CubedPatternTransform.double(data)), "")
            },
            {label: "Reverse", action: () => transform(data => Option.wrap(CubedPatternTransform.reverse(data)), "")},
            {label: "Invert…", action: invert},
            {label: "Export to Note Region", separatorBefore: true, action: () => exportTo("region")},
            {label: "Export to Note Clip", action: () => exportTo("clip")},
            {label: "Import Selected Region or Clip", selectable: project.selectedNotes().nonEmpty(), action: importSelected},
            {
                label: "Copy Pattern", separatorBefore: true,
                action: () => clipboard.writeBytes(CubedPatternData.Type, encode(CubedPatterns.read(context)))
                    .then(() => notify("Pattern copied", "Copy"), EmptyExec)
            },
            {
                label: "Paste Pattern",
                action: () => clipboard.readBytes(CubedPatternData.Type)
                    .then(data => apply(data.flatMap(decode), "No pattern in clipboard"), EmptyExec)
            },
            {
                label: "Copy Pattern to JSON", separatorBefore: true,
                action: () => Clipboard.writeText(CubedPatternData.toJSON(CubedPatterns.read(context)))
                    .then(() => notify("Pattern copied as JSON", "Copy"), EmptyExec)
            },
            {
                label: "Paste Pattern from JSON",
                action: () => Clipboard.readText()
                    .then(text => apply(CubedPatternData.fromJSON(text), "No readable pattern JSON in clipboard"), EmptyExec)
            },
            {label: "Load ABL .pat…", separatorBefore: true, action: loadAbl}
        ]
    }
}
