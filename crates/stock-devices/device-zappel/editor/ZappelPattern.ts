import {clamp, int, Optional} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"

/** the packed step words of the ideas, as pattern.rs reads them */
export namespace ZappelPattern {
    export const Tracks = 8
    export const Drums = 4
    export const Steps = 16
    export const Count = 8
    export const StepPulses = 240
    /** the lane after the tracks holds the tricks */
    export const TrickLane = Tracks
    export const Chord = 7
    /** the places of the scale a step can have, the root in the middle */
    export const Places = 15
    export const Middle = 7
    export const Arp = 6
    // WASM CONTRACT: the zones of device.rs, the first key of the drums and the key that plays C on every instrument
    export const DrumKeys = 8
    const ZoneRoots: ReadonlyArray<int> = [0, 0, 0, 0, 24, 72, 108, 48]
    export const Speeds: ReadonlyArray<number> = [0.25, 0.5, 1, 1.5, 2]
    export type Loudness = 0 | 1 | 2
    /** a step in plain numbers, `magic` 0 is none */
    export type Step = {
        readonly on: boolean
        readonly place: int
        readonly magic: int
        readonly value: int
        /** 0 is normal, 1 quiet, 2 loud */
        readonly loudness: int
        /** 0 is normal, 1 short, 2 until the next note */
        readonly length: int
    }
    export const Empty: Step = {on: false, place: Middle, magic: 0, value: 0, loudness: 0, length: 0}
    const Scales: ReadonlyArray<ReadonlyArray<int>> = [
        [0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 8, 10], [0, 2, 3, 5, 7, 9, 10], [0, 3, 5, 7, 10], [0, 1, 4, 5, 7, 8, 10], [0, 2, 4, 6, 7, 9, 11]
    ]
    export const Notes: ReadonlyArray<string> = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

    export const pack = ({on, place, magic, value, loudness, length}: Step): int => on
        ? 1 | magic << 1 | value << 5 | clamp(place, 0, Places - 1) << 8 | loudness << 16 | length << 18 : 0
    export const unpack = (word: int): Step => (word & 1) === 0 ? Empty : {
        on: true, magic: word >> 1 & 15, value: word >> 5 & 7, place: word >> 8 & 63, loudness: word >> 16 & 3, length: word >> 18 & 3
    }

    export const isDrum = (track: int): boolean => track < Drums
    export const pathOf = (track: int, name: string): string => `track${track + 1}${name}`

    /** semitones from C to a place of the scale, 0 is the root */
    export const semitones = (scale: int, root: int, degree: int): int => {
        const steps = Scales[scale]
        const octave = Math.floor(degree / steps.length)
        return root + octave * 12 + steps[degree - octave * steps.length]
    }

    export const current = ({parameters}: PluginEditorContext): int => parameters.number("patternIndex").getValue()
    export const wordOf = (context: PluginEditorContext, lane: int, slot: int, pattern: int = current(context)) =>
        context.fields.number(`patterns.${pattern}.steps.${lane * Steps + slot}`)
    export const stepOf = (context: PluginEditorContext, lane: int, slot: int): Step => unpack(wordOf(context, lane, slot).getValue())
    export const words = (context: PluginEditorContext, pattern: int = current(context)): ReadonlyArray<int> =>
        Array.from({length: (Tracks + 1) * Steps}, (_, index) => wordOf(context, 0, index, pattern).getValue())
    export const isUsed = (context: PluginEditorContext, pattern: int): boolean => words(context, pattern).some(word => word !== 0)

    /** the setters run inside an edit */
    export const change = (context: PluginEditorContext, lane: int, slot: int, changes: Partial<Step>): void =>
        wordOf(context, lane, slot).setValue(pack({...stepOf(context, lane, slot), ...changes}))
    export const setLane = (context: PluginEditorContext, lane: int, values: ReadonlyArray<int>): void =>
        values.forEach((value, slot) => wordOf(context, lane, slot).setValue(value))
    export const setWords = (context: PluginEditorContext, values: ReadonlyArray<int>, pattern: int = current(context)): void =>
        values.forEach((value, index) => wordOf(context, 0, index, pattern).setValue(value))

    const numbers = ({parameters}: PluginEditorContext) => (name: string): int => parameters.number(name).getValue()

    /** the MIDI key that plays semitones from C on a track */
    export const zoneKey = (track: int, tone: int): int =>
        isDrum(track) ? DrumKeys + track : clamp(ZoneRoots[track] + (track === Chord ? (tone % 12 + 12) % 12 : tone), 0, 127)
    /** the semitones from C a place is at */
    export const toneOf = (context: PluginEditorContext, place: int): int => {
        const number = numbers(context)
        return semitones(number("scale"), number("root"), place - Middle)
    }
    export const keyOf = (context: PluginEditorContext, track: int, place: int): int => zoneKey(track, toneOf(context, place))
    /** the place closest to semitones from C, and whether it is exactly there */
    export const placeOf = (context: PluginEditorContext, tone: int): readonly [place: int, exact: boolean] => {
        const tones = Array.from({length: Places}, (_, place) => Math.abs(toneOf(context, place) - tone))
        const distance = Math.min(...tones)
        return [tones.indexOf(distance), distance === 0]
    }

    export const noteName = (context: PluginEditorContext, place: int): string => Notes[(toneOf(context, place) % 12 + 12) % 12]

    /** the step a track is closest to, and whether it has yet to come */
    export const nearest = (context: PluginEditorContext, track: int, playing: int): Optional<readonly [slot: int, ahead: boolean]> => {
        if (playing < 0) {return undefined}
        const number = numbers(context)
        const at = context.project.position.getValue() / StepPulses * Speeds[number(pathOf(track, "Speed"))]
        const ahead = at - Math.floor(at) > 0.5
        return [ahead ? (playing + 1) % number(pathOf(track, "Length")) : playing, ahead]
    }
}
