import {clamp, int, isNull, Nullable, Optional, unitValue} from "@opendaw/lib-std"
import type {ppqn} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {SchnipselExample} from "./SchnipselExamples"

/** the packed step, motion and sound words, as pattern.rs reads them */
export namespace SchnipselPattern {
    export const Count = 16
    export const Steps = 16
    export const Parts = 10
    export const StepPulses = 240
    export const RootKey = 36
    export const Moves = 128
    /** the knobs a motion sequence records, in the order of the words */
    export const Knobs: ReadonlyArray<string> = ["Start", "Length", "HiCut", "Speed", "PitchInt", "PitchAttack", "PitchDecay", "Level", "Pan", "Attack", "Decay"]
    export const Switches = ["Reverse", "Loop", "Reverb"] as const
    /** pixels to drag across all sounds, few enough to reach each */
    export const SampleGuide = {trackLength: 750}
    const Groups = 4
    const Resolution = 1022
    const AllSteps = 0xffff
    const SampleMask = 0xffff
    const SwitchBit = 16
    const Plain: Readonly<Record<string, number>> = {
        Start: 0, Length: 1, HiCut: 1, Speed: 0, PitchInt: 0, PitchAttack: 0, PitchDecay: 0.4, Pan: 0, Attack: 0, Decay: 1, Delay: 0
    }

    export const has = (mask: int, slot: int): boolean => (mask >> slot & 1) === 1
    export const write = (mask: int, slot: int, value: boolean): int => value ? mask | 1 << slot : mask & ~(1 << slot)

    const quantize = (unit: unitValue): int => Math.round(clamp(unit, 0, 1) * Resolution) + 1
    /** a movement of a knob on a step, never 0 */
    export const packMove = (part: int, slot: int, knob: int, unit: unitValue): int => quantize(unit) | knob << 10 | slot << 14 | part << 18
    /** the place of a movement among the words, a free one when it is new, -1 when all are taken */
    export const placeOf = (words: ReadonlyArray<int>, move: int): int => {
        const found = words.findIndex(word => word !== 0 && word >> 10 === move >> 10)
        return found >= 0 ? found : words.indexOf(0)
    }
    export const partOfMove = (word: int): int => word >> 18
    /** 0 is no value */
    export const packValue = (word: int, slot: int, bits: Nullable<int>): int =>
        (word & ~(0x3ff << (slot * 10))) | (isNull(bits) ? 0 : bits << (slot * 10))
    export const unpackValue = (word: int, slot: int): int => (word >> (slot * 10)) & 0x3ff

    /** a sample with its switches, never 0 */
    export const packSource = (sample: int, switches: ReadonlyArray<boolean>): int =>
        switches.reduce((bits, on, index) => on ? bits | 1 << (index + SwitchBit) : bits, sample + 1)

    /** the slot a hit played at `position` belongs to, the nearest of the active steps */
    export const nearest = (position: ppqn, skipped: int): Optional<int> => {
        const active = Array.from({length: Steps}, (_, slot) => slot).filter(slot => !has(skipped, slot))
        return active.length === 0 ? undefined : active[Math.round(position / StepPulses) % active.length]
    }

    export const current = (context: PluginEditorContext): int => context.parameters.number("patternIndex").getValue()
    export const selected = (context: PluginEditorContext) => context.fields.number("part")
    export const nameOf = (part: int, value: string): string => `part${part + 1}${value}`
    export const knobOf = (context: PluginEditorContext, part: int, knob: string) => context.parameters.number(nameOf(part, knob))
    export const switchOf = (context: PluginEditorContext, part: int, name: string) => context.parameters.boolean(nameOf(part, name))
    export const stepsOf = (context: PluginEditorContext, part: int, pattern: int = current(context)) =>
        context.fields.number(`patterns.${pattern}.steps.${part}`)
    export const skippedOf = (context: PluginEditorContext, pattern: int = current(context)) =>
        context.fields.number(`patterns.${pattern}.skipped`)
    const moveOf = (context: PluginEditorContext, index: int, pattern: int = current(context)) =>
        context.fields.number(`patterns.${pattern}.motion.${index}`)
    const soundOf = (context: PluginEditorContext, part: int, group: int, pattern: int) =>
        context.fields.number(`patterns.${pattern}.sound.${part * Groups + group}`)
    const sourceOf = (context: PluginEditorContext, part: int, pattern: int) => context.fields.number(`patterns.${pattern}.sources.${part}`)
    export const steps = (context: PluginEditorContext, pattern: int = current(context)): ReadonlyArray<int> =>
        Array.from({length: Parts}, (_, part) => stepsOf(context, part, pattern).getValue())
    export const motion = (context: PluginEditorContext, pattern: int = current(context)): ReadonlyArray<int> =>
        Array.from({length: Moves}, (_, index) => moveOf(context, index, pattern).getValue())

    /** the setters below run inside an edit */
    export const setSteps = (context: PluginEditorContext, values: ReadonlyArray<int>, pattern: int = current(context)): void =>
        values.forEach((value, part) => stepsOf(context, part, pattern).setValue(value))
    export const setMotion = (context: PluginEditorContext, values: ReadonlyArray<int>, pattern: int = current(context)): void =>
        values.forEach((value, index) => moveOf(context, index, pattern).setValue(value))
    /** false when there is no room for another movement */
    export const move = (context: PluginEditorContext, part: int, slot: int, knob: int): boolean => {
        const word = packMove(part, slot, knob, knobOf(context, part, Knobs[knob]).getUnitValue())
        const place = placeOf(motion(context), word)
        if (place < 0) {return false}
        moveOf(context, place).setValue(word)
        return true
    }
    export const saveSound = (context: PluginEditorContext, pattern: int): void => Array.from({length: Parts}, (_, part) => part).forEach(part => {
        const values = Knobs.map(name => quantize(knobOf(context, part, name).getUnitValue()))
        sourceOf(context, part, pattern).setValue(packSource(knobOf(context, part, "Sample").getValue(),
            Switches.map(name => switchOf(context, part, name).getValue())))
        Array.from({length: Groups}, (_, group) => soundOf(context, part, group, pattern).setValue(
            values.slice(group * 3, (group + 1) * 3).reduce((word, value, slot) => packValue(word, slot, value), 0)))
    })
    /** a memory never saved leaves the knobs where they are */
    export const loadSound = (context: PluginEditorContext, pattern: int): void => Array.from({length: Parts}, (_, part) => part).forEach(part => {
        const read = (index: int) => unpackValue(soundOf(context, part, Math.floor(index / 3), pattern).getValue(), index % 3)
        Knobs.forEach((name, knob) => {
            const bits = read(knob)
            if (bits === 0) {return}
            const parameter = knobOf(context, part, name)
            parameter.setValue(parameter.valueMapping.y((bits - 1) / Resolution))
        })
        const source = sourceOf(context, part, pattern).getValue()
        if (source === 0) {return}
        knobOf(context, part, "Sample").setValue((source & SampleMask) - 1)
        Switches.forEach((name, index) => switchOf(context, part, name).setValue(has(source, index + SwitchBit)))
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
        const [hits, skipped, moves] = [steps(context), skippedOf(context).getValue(), motion(context)]
        setSteps(context, hits, pattern)
        skippedOf(context, pattern).setValue(skipped)
        setMotion(context, moves, pattern)
        saveSound(context, pattern)
        parameters.number("chain").setValue(1)
        parameters.number("patternIndex").setValue(pattern)
    }
    export const isUsed = (context: PluginEditorContext, pattern: int): boolean => steps(context, pattern).some(mask => mask !== 0)

    export const maskOf = (steps: Optional<string>): int =>
        Array.from(steps ?? "").reduce((mask, char, slot) => char === "x" ? mask | 1 << slot : mask, 0)
    /** parts with an own sample keep it and their knobs */
    export const apply = (context: PluginEditorContext, {parts, swing, bass, treble, reverbMix}: SchnipselExample): void => {
        const {parameters} = context
        parts.forEach(({sample, steps, knobs, switches}, part) => {
            stepsOf(context, part).setValue(maskOf(steps))
            switchOf(context, part, "Mute").setValue(false)
            if (knobOf(context, part, "Sample").getValue() === 0 && !context.project.audioFile(context.fields.pointer(nameOf(part, "File"))).isEmpty()) {return}
            knobOf(context, part, "Sample").setValue(sample)
            Object.entries({...Plain, Level: 0.75, ...knobs}).forEach(([name, value]) => knobOf(context, part, name).setValue(value))
            Switches.forEach(name => switchOf(context, part, name).setValue(switches?.includes(name) === true))
        })
        skippedOf(context).setValue(0)
        setMotion(context, new Array<int>(Moves).fill(0))
        parameters.number("chain").setValue(1)
        parameters.number("swing").setValue(swing ?? 0)
        parameters.number("bass").setValue(bass ?? 0)
        parameters.number("treble").setValue(treble ?? 0)
        parameters.number("reverbMix").setValue(reverbMix ?? 0.3)
    }

    const activeSlots = (context: PluginEditorContext): ReadonlyArray<int> => {
        const skipped = skippedOf(context).getValue() & AllSteps
        return Array.from({length: Steps}, (_, slot) => slot).filter(slot => !has(skipped, slot))
    }
    export const duration = (context: PluginEditorContext): ppqn => activeSlots(context).length * StepPulses
    export const notes = (context: PluginEditorContext): ReadonlyArray<PluginEditorContext.Note> => {
        const masks = steps(context)
        return activeSlots(context).flatMap((slot, step) => masks.flatMap((mask, part) => has(mask, slot)
            ? [{position: step * StepPulses, duration: StepPulses * 0.9, pitch: RootKey + part, velocity: 1.0}] : []))
    }
}
