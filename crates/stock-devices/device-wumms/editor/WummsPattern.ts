import {clamp, int, isDefined, isNull, Nullable, Optional, unitValue} from "@opendaw/lib-std"
import type {ppqn} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {WummsExample} from "./WummsExamples"

/** the packed step, motion and sound words, as pattern.rs reads them */
export namespace WummsPattern {
    export const Count = 16
    export const Steps = 16
    export const StepPulses = 240
    export const RootKey = 33
    export const Bits = {on: 1, accent: 2, slide: 4, reverse: 8, skipped: 16} as const
    /** the knobs a motion sequence records, in the order of the words */
    export const Knobs: ReadonlyArray<string> = ["pitch", "bend", "time", "pulseColour", "pulseLevel", "attack", "decay", "drive", "tone"]
    export const Groups = 3
    const NoteShift = 8
    const NoteMask = 0x3f
    const Resolution = 1022
    const Names: ReadonlyArray<string> = ["A", "A#", "B", "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#"]

    export const has = (word: int, bit: int): boolean => (word & bit) !== 0
    export const write = (word: int, bit: int, value: boolean): int => value ? word | bit : word & ~bit
    export const noteOf = (word: int): int => (word >> NoteShift) & NoteMask
    export const withNote = (word: int, note: int): int =>
        (word & ~(NoteMask << NoteShift)) | (clamp(note, 0, 48) << NoteShift)
    /** semitones above the lowest key as a name: A, A#, ... A+ an octave up */
    export const noteName = (note: int): string => `${Names[note % 12]}${"+".repeat(Math.floor(note / 12))}`

    /** 0 is no value */
    export const packKnob = (word: int, slot: int, unit: Nullable<unitValue>): int =>
        (word & ~(0x3ff << (slot * 10))) | ((isNull(unit) ? 0 : Math.round(clamp(unit, 0, 1) * Resolution) + 1) << (slot * 10))
    export const unpackKnob = (word: int, slot: int): Optional<unitValue> => {
        const bits = (word >> (slot * 10)) & 0x3ff
        return bits === 0 ? undefined : (bits - 1) / Resolution
    }

    /** the slot a hit played at `position` belongs to, the nearest of the active steps, and its place in the chain */
    export const nearest = (position: ppqn, steps: ReadonlyArray<int>): Optional<int> => {
        const active = steps.flatMap((word, slot) => has(word, Bits.skipped) ? [] : [slot])
        return active.length === 0 ? undefined : active[Math.round(position / StepPulses) % active.length]
    }

    export const current = (context: PluginEditorContext): int => context.parameters.number("patternIndex").getValue()
    export const stepOf = (context: PluginEditorContext, slot: int, pattern: int = current(context)) =>
        context.fields.number(`patterns.${pattern}.steps.${slot}`)
    export const motionOf = (context: PluginEditorContext, slot: int, group: int, pattern: int = current(context)) =>
        context.fields.number(`patterns.${pattern}.motion.${slot * Groups + group}`)
    export const soundOf = (context: PluginEditorContext, group: int, pattern: int = current(context)) =>
        context.fields.number(`patterns.${pattern}.sound.${group}`)
    export const words = (context: PluginEditorContext, pattern: int = current(context)): ReadonlyArray<int> =>
        Array.from({length: Steps}, (_, slot) => stepOf(context, slot, pattern).getValue())
    export const motion = (context: PluginEditorContext, pattern: int = current(context)): ReadonlyArray<int> =>
        Array.from({length: Steps * Groups}, (_, index) =>
            motionOf(context, Math.floor(index / Groups), index % Groups, pattern).getValue())

    /** the setters below run inside an edit */
    export const setWords = (context: PluginEditorContext, values: ReadonlyArray<int>, pattern: int = current(context)): void =>
        values.forEach((value, slot) => stepOf(context, slot, pattern).setValue(value))
    export const setMotion = (context: PluginEditorContext, values: ReadonlyArray<int>, pattern: int = current(context)): void =>
        values.forEach((value, index) => motionOf(context, Math.floor(index / Groups), index % Groups, pattern).setValue(value))
    export const moveKnob = (context: PluginEditorContext, slot: int, knob: int, unit: unitValue): void => {
        const field = motionOf(context, slot, Math.floor(knob / Groups))
        field.setValue(packKnob(field.getValue(), knob % Groups, unit))
    }
    export const saveSound = (context: PluginEditorContext, pattern: int): void => {
        const units = Knobs.map(name => context.parameters.number(name).getUnitValue())
        Array.from({length: Groups}, (_, group) => soundOf(context, group, pattern).setValue(
            units.slice(group * Groups, (group + 1) * Groups).reduce((word, unit, slot) => packKnob(word, slot, unit), 0)))
    }
    /** a memory never saved leaves the knobs where they are */
    export const loadSound = (context: PluginEditorContext, pattern: int): void => Knobs.forEach((name, knob) => {
        const unit = unpackKnob(soundOf(context, Math.floor(knob / Groups), pattern).getValue(), knob % Groups)
        if (isDefined(unit)) {
            const parameter = context.parameters.number(name)
            parameter.setValue(parameter.valueMapping.y(unit))
        }
    })
    export const load = (context: PluginEditorContext, first: int, last: int): void => {
        const {parameters} = context
        saveSound(context, current(context))
        loadSound(context, first)
        parameters.number("chain").setValue(last - first + 1)
        parameters.number("patternIndex").setValue(first)
    }
    export const save = (context: PluginEditorContext, pattern: int): void => {
        const {parameters} = context
        const steps = words(context)
        const moves = motion(context)
        setWords(context, steps, pattern)
        setMotion(context, moves, pattern)
        saveSound(context, pattern)
        parameters.number("chain").setValue(1)
        parameters.number("patternIndex").setValue(pattern)
    }
    export const isUsed = (context: PluginEditorContext, pattern: int): boolean =>
        words(context, pattern).some(word => has(word, Bits.on))

    export const apply = (context: PluginEditorContext, {steps, notes, slides, reversed, knobs}: WummsExample): void => {
        setWords(context, Array.from({length: Steps}, (_, slot) => {
            const char = steps.charAt(slot)
            const flags = (char === "." ? 0 : Bits.on) | (char === "X" ? Bits.accent : 0)
                | (slides?.charAt(slot) === "x" ? Bits.slide : 0) | (reversed?.charAt(slot) === "x" ? Bits.reverse : 0)
            return withNote(flags, notes?.[slot] ?? 0)
        }))
        setMotion(context, new Array<int>(Steps * Groups).fill(0))
        Object.entries(knobs).forEach(([name, value]) => context.parameters.number(name).setValue(value))
        context.parameters.number("roll").setValue(0)
        context.parameters.number("octave").setValue(0)
    }

    export const notes = (context: PluginEditorContext): ReadonlyArray<PluginEditorContext.Note> => {
        const accent = context.parameters.number("accent").getValue()
        return words(context).filter(word => !has(word, Bits.skipped)).flatMap((word, step) => has(word, Bits.on) ? [{
            position: step * StepPulses, duration: StepPulses * (has(word, Bits.slide) ? 1.05 : 0.9),
            pitch: RootKey + noteOf(word), velocity: 0.6 + (has(word, Bits.accent) ? 0.4 * accent : 0)
        }] : [])
    }
}
