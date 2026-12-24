import {int, Optional} from "@opendaw/lib-std"
import type {ppqn} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {KlangkreisExample} from "./KlangkreisExamples"
import {KlangkreisVoices} from "./KlangkreisVoices"

export type KlangkreisLane = "strike" | "accent" | "rub"

/** the packed step words, as pattern.rs reads them */
export namespace KlangkreisPattern {
    export const Count = 16
    export const Steps = 16
    export const Skipped = 1 << 24
    /** the lowest of the eight keys */
    export const RootKey = 36
    export const Paces: ReadonlyArray<string> = ["1/16", "1/8", "1/4", "1/2"]
    const SixteenthPulses = 240
    const Shifts: Readonly<Record<KlangkreisLane, int>> = {strike: 0, accent: 8, rub: 16}

    export const bitOf = (lane: KlangkreisLane, voice: int): int => 1 << (Shifts[lane] + voice)
    export const has = (word: int, bit: int): boolean => (word & bit) !== 0
    /** an accent needs something to accent, and goes with it */
    export const write = (word: int, lane: KlangkreisLane, voice: int, value: boolean): int => {
        const bit = bitOf(lane, voice)
        const next = value ? word | bit : word & ~bit
        const sounds = bitOf("strike", voice) | bitOf("rub", voice)
        return lane === "accent"
            ? value && !has(next, sounds) ? next | bitOf("strike", voice) : next
            : has(next, sounds) ? next : next & ~bitOf("accent", voice)
    }
    export const isEmpty = (word: int): boolean => (word & (Skipped - 1)) === 0
    /** the word without anything of a voice */
    export const without = (word: int, voice: int): int =>
        word & ~(bitOf("strike", voice) | bitOf("accent", voice) | bitOf("rub", voice))

    export const words = ({lines}: KlangkreisExample): ReadonlyArray<int> => Array.from({length: Steps}, (_, slot) =>
        KlangkreisVoices.All.reduce((word, {name}, voice) => {
            const char = lines[name]?.charAt(slot) ?? "."
            return word | ("xXR".includes(char) ? bitOf("strike", voice) : 0)
                | (char === "X" ? bitOf("accent", voice) : 0) | ("rR".includes(char) ? bitOf("rub", voice) : 0)
        }, 0))

    /** the step nearest to `position` while each lasts `pulses`, among those that are not skipped */
    export const nearest = (position: ppqn, pulses: ppqn, steps: ReadonlyArray<int>): Optional<int> => {
        const active = steps.flatMap((word, slot) => has(word, Skipped) ? [] : [slot])
        return active.length === 0 ? undefined : active[Math.round(position / pulses) % active.length]
    }

    export const stepPulses = ({parameters}: PluginEditorContext): ppqn => SixteenthPulses << parameters.number("pace").getValue()
    export const current = ({parameters}: PluginEditorContext): int => parameters.number("patternIndex").getValue()
    export const stepOf = (context: PluginEditorContext, slot: int, pattern: int = current(context)) =>
        context.fields.number(`patterns.${pattern}.steps.${slot}`)
    export const read = (context: PluginEditorContext, pattern: int = current(context)): ReadonlyArray<int> =>
        Array.from({length: Steps}, (_, slot) => stepOf(context, slot, pattern).getValue())
    export const isUsed = (context: PluginEditorContext, pattern: int = current(context)): boolean =>
        read(context, pattern).some(word => !isEmpty(word))

    /** the setters below run inside an edit */
    export const store = (context: PluginEditorContext, values: ReadonlyArray<int>, pattern: int = current(context)): void =>
        values.forEach((value, slot) => stepOf(context, slot, pattern).setValue(value))
    export const apply = (context: PluginEditorContext, example: KlangkreisExample): void => {
        const {parameters} = context
        store(context, words(example))
        parameters.number("pace").setValue(example.pace)
        KlangkreisVoices.All.forEach(({tune}, voice) => parameters.number(tune).setValue(example.tunes?.[voice] ?? 0))
        Object.entries(example.knobs).forEach(([name, value]) => parameters.number(name).setValue(value))
    }

    /** the strikes as notes, rubbing has none */
    export const notes = (context: PluginEditorContext): ReadonlyArray<PluginEditorContext.Note> => {
        const pulses = stepPulses(context)
        return read(context).filter(word => !has(word, Skipped)).flatMap((word, step) =>
            KlangkreisVoices.All.flatMap((_, voice) => has(word, bitOf("strike", voice)) ? [{
                position: step * pulses, duration: pulses, pitch: RootKey + voice,
                velocity: has(word, bitOf("accent", voice)) ? 1.0 : 0.55
            }] : []))
    }
}
