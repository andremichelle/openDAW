import {clamp, int} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {KnarzExample} from "./KnarzExamples"

/** the packed step words of the three sequences, as pattern.rs reads them */
export namespace KnarzPattern {
    export const Count = 8
    export const Steps = 16
    export const Lanes = 3
    export const StepPulses = 240
    export const LowestKey = 21
    // `pitched` is only for the editor: the step was given a note
    export const Bits = {on: 1, slide: 4, skipped: 16, pitched: 32} as const
    const NoteShift = 8
    const NoteMask = 0x7f
    const HighestNote = 87
    const Names: ReadonlyArray<string> = ["A", "A#", "B", "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#"]
    // the oscillators each sequence plays, by the grouping
    const Groups: ReadonlyArray<ReadonlyArray<int>> = [[1, 2, 4], [3, 0, 4], [7, 0, 0]]

    export const has = (word: int, bit: int): boolean => (word & bit) !== 0
    export const write = (word: int, bit: int, value: boolean): int => value ? word | bit : word & ~bit
    export const noteOf = (word: int): int => (word >> NoteShift) & NoteMask
    export const withNote = (word: int, note: int): int =>
        (word & ~(NoteMask << NoteShift)) | (clamp(note, 0, HighestNote) << NoteShift) | Bits.pitched
    export const noteName = (note: int): string => `${Names[note % 12]}${Math.floor((note + LowestKey) / 12) - 1}`

    /** the sequence that plays an oscillator, the first of its group */
    export const laneOf = (group: int, oscillator: int): int => group === 2 || (group === 1 && oscillator === 1) ? 0 : oscillator
    export const maskOf = (group: int, lane: int): int => Groups[group][lane]
    export const isPlayed = (group: int, lane: int): boolean => maskOf(group, lane) !== 0

    export const current = (context: PluginEditorContext): int => context.parameters.number("patternIndex").getValue()
    export const stepOf = (context: PluginEditorContext, lane: int, slot: int, pattern: int = current(context)) =>
        context.fields.number(`patterns.${pattern}.steps.${lane * Steps + slot}`)
    export const words = (context: PluginEditorContext, lane: int, pattern: int = current(context)): ReadonlyArray<int> =>
        Array.from({length: Steps}, (_, slot) => stepOf(context, lane, slot, pattern).getValue())
    export const all = (context: PluginEditorContext, pattern: int = current(context)): ReadonlyArray<int> =>
        Array.from({length: Lanes}, (_, lane) => words(context, lane, pattern)).flat()

    /** the setters run inside an edit */
    export const setWords = (context: PluginEditorContext, lane: int, values: ReadonlyArray<int>): void =>
        values.forEach((value, slot) => stepOf(context, lane, slot).setValue(value))
    export const setAll = (context: PluginEditorContext, values: ReadonlyArray<int>, pattern: int = current(context)): void =>
        values.forEach((value, index) => stepOf(context, Math.floor(index / Steps), index % Steps, pattern).setValue(value))
    export const load = ({parameters}: PluginEditorContext, pattern: int): void => parameters.number("patternIndex").setValue(pattern)
    export const save = (context: PluginEditorContext, pattern: int): void => {
        setAll(context, all(context), pattern)
        load(context, pattern)
    }
    export const isUsed = (context: PluginEditorContext, pattern: int): boolean => all(context, pattern).some(word => has(word, Bits.on))

    export const apply = (context: PluginEditorContext, {group, lanes, knobs, switches}: KnarzExample): void => {
        const {parameters} = context
        setAll(context, Array.from({length: Lanes}, (_, lane) => Array.from({length: Steps}, (_, slot) => {
            const note = lanes[lane]?.notes[slot] ?? -1
            return note < 0 ? 0 : withNote(Bits.on | (lanes[lane]?.slides?.charAt(slot) === "x" ? Bits.slide : 0), note)
        })).flat())
        parameters.number("group").setValue(group)
        Object.entries(knobs).forEach(([name, value]) => parameters.number(name).setValue(value))
        const on: ReadonlyArray<string> = switches
        Switches.forEach(name => parameters.boolean(name).setValue(on.includes(name)))
    }
    const Switches = ["lfoAmp", "lfoPitch", "lfoCutoff", "sustain", "ampEg"] as const

    /** the notes of one bar, a chord where the sequences differ */
    export const notes = (context: PluginEditorContext): ReadonlyArray<PluginEditorContext.Note> => {
        const group = context.parameters.number("group").getValue()
        return Array.from({length: Lanes}, (_, lane) => lane).filter(lane => isPlayed(group, lane)).flatMap(lane => {
            const active = words(context, lane).filter(word => !has(word, Bits.skipped))
            return active.length === 0 ? [] : Array.from({length: Steps}, (_, step) => step).flatMap(step => {
                const word = active[step % active.length]
                return has(word, Bits.on) ? [{
                    position: step * StepPulses, duration: StepPulses * (has(word, Bits.slide) ? 1.05 : 0.55),
                    pitch: LowestKey + noteOf(word), velocity: 0.8
                }] : []
            })
        })
    }
}
