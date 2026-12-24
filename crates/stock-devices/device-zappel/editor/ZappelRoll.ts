import {int, isDefined} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import type {PianoRollButton} from "../../step-machine/editor/PianoRollButton"
import {ZappelPattern} from "./ZappelPattern"

/** plays the steps as pattern.rs does and writes down the keys, chance falls on its likely side */
export namespace ZappelRoll {
    const {Arp, Chord, Count, Middle, Speeds, StepPulses, Steps, Tracks, isDrum, pathOf, toneOf, unpack, zoneKey} = ZappelPattern
    const Bar = StepPulses * Steps
    const Rattle = 1, Again = 2, Maybe = 3, Every = 4, Climb = 5, Descend = 6, Stack = 10, Late = 11
    const Rattles: ReadonlyArray<int> = [2, 3, 4, 5, 6, 8, 12, 16]
    const Stacks: ReadonlyArray<ReadonlyArray<int>> = [[2], [4], [7], [2, 4], [4, 7], [2, 4, 6], [-7], [1, 4]]
    const Pearls: ReadonlyArray<int> = [0, 2, 4, 7, 4, 2]
    const Loudness: ReadonlyArray<number> = [0.72, 0.4, 1, 1]
    const LongestBars = 4

    type Step = ZappelPattern.Step
    type Lane = { readonly steps: ReadonlyArray<Step>, readonly pulses: number }

    const repeats = ({on, magic, value}: Step): int => on && magic === Again ? value + 2 : 1

    /** where a track is after `index` of its steps */
    export const placeAt = (steps: ReadonlyArray<Step>, index: int): { readonly slot: int, readonly round: int, readonly before: int, readonly hits: int } => {
        const order = steps.flatMap((step, slot) => Array.from({length: repeats(step)}, () => slot))
        const at = index % order.length
        return {
            slot: order[at], round: Math.floor(index / order.length),
            before: order.slice(0, at).filter(slot => steps[slot].on).length, hits: order.filter(slot => steps[slot].on).length
        }
    }

    const lanesOf = (context: PluginEditorContext, pattern: int): ReadonlyArray<Lane> => {
        const words = ZappelPattern.words(context, pattern)
        return Array.from({length: Tracks}, (_, track) => {
            const number = (name: string): number => context.parameters.number(pathOf(track, name)).getValue()
            return {steps: words.slice(track * Steps, track * Steps + number("Length")).map(unpack), pulses: StepPulses / Speeds[number("Speed")]}
        })
    }

    const chordAt = ({steps, pulses}: Lane, position: number): int => {
        const {slot} = placeAt(steps, Math.floor(position / pulses))
        const found = steps.map((_, back) => steps[(slot + steps.length - back) % steps.length]).find(({on}) => on)
        return isDefined(found) ? found.place - Middle : 0
    }

    const notesOf = (context: PluginEditorContext, lanes: ReadonlyArray<Lane>, track: int, from: number): ReadonlyArray<PluginEditorContext.Note> => {
        const {steps, pulses} = lanes[track]
        const swing = context.parameters.number("swing").getValue() * 0.5
        return Array.from({length: Math.ceil(Bar / pulses)}, (_, offset) => Math.ceil(from / pulses) + offset).flatMap(index => {
            const start = index * pulses
            const {slot, round, before, hits} = placeAt(steps, index)
            const {on, place, magic, value, loudness, length} = steps[slot]
            if (!on || start >= from + Bar || magic === Maybe && value > 3 || magic === Every && round % (value + 2) !== value + 1) {return []}
            const climbed = round % (value + 2)
            const pearl = track === Arp ? chordAt(lanes[Chord], start) + Pearls[(round * hits + before) % Pearls.length] : 0
            const degree = place - Middle + pearl + (magic === Climb ? climbed : magic === Descend ? -climbed : 0)
            const degrees = [degree, ...(magic === Stack && !isDrum(track) && track !== Chord ? Stacks[value].map(more => degree + more) : [])]
            const next = steps.findIndex((_, ahead) => steps[(slot + ahead + 1) % steps.length].on) + 1
            const strokes = magic === Rattle ? Rattles[value] : 1
            const gate = (length === 1 ? 0.3 : length === 2 ? next * 0.97 : 0.85) / strokes
            const late = Math.min(0.98, (index % 2 === 1 ? swing : 0) + (magic === Late ? (value + 1) * 0.09 : 0))
            return Array.from({length: strokes}, (_, stroke) => degrees.map(tone => ({
                position: Math.round(start - from + (late + stroke / strokes) * pulses), duration: Math.max(1, Math.round(gate * pulses)),
                pitch: zoneKey(track, toneOf(context, tone + Middle)), velocity: Loudness[loudness] * (1 - 0.45 * stroke / strokes)
            }))).flat()
        })
    }

    /** the ideas of the chain, long enough for what changes from round to round */
    export const pattern = (context: PluginEditorContext): PianoRollButton.Pattern => {
        const {parameters} = context
        const chain = parameters.number("chain").getValue()
        const ideas = Array.from({length: chain}, (_, index) => (ZappelPattern.current(context) + index) % Count)
        const lanes = ideas.map(idea => lanesOf(context, idea))
        const same = lanes.flat().every(({steps, pulses}) => steps.every(step => !step.on)
            || steps.length === Steps && pulses === StepPulses && !steps.some(({magic}) => [Again, Every, Climb, Descend].includes(magic)))
        const bars = same ? chain : chain * Math.ceil(LongestBars / chain)
        const audible = Array.from({length: Tracks}, (_, track) => track).filter(track => !parameters.boolean(pathOf(track, "Mute")).getValue())
        return {
            name: `Zappel ${ZappelPattern.current(context) + 1}`, duration: bars * Bar,
            notes: Array.from({length: bars}, (_, bar) => audible.flatMap(track => notesOf(context, lanes[bar % chain], track, bar * Bar)
                .map(note => ({...note, position: note.position + bar * Bar})))).flat(),
            // the tricks stay, no key plays them
            clear: () => ideas.forEach(idea => audible.forEach(track =>
                Array.from({length: Steps}, (_, slot) => ZappelPattern.wordOf(context, track, slot, idea).setValue(0))))
        }
    }
}
