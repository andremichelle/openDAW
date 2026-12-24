import {int, isDefined} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {ZappelDefaults} from "./ZappelDefaults"
import {ZappelLabels} from "./ZappelLabels"
import {ZappelPattern} from "./ZappelPattern"

/** One track of an idea. A drum: X loud, x normal, o quiet. An instrument: the place in the scale from the root, then _ for long, ' for short, ! for loud,
 * ? for quiet. A dot is a rest. */
export type Part = {
    readonly steps: string
    readonly sound?: int
    readonly tone?: ReadonlyArray<number>
    /** by the name of the parameter without the track */
    readonly knobs?: Readonly<Record<string, number>>
    /** the step, the number of the magic and its value */
    readonly magic?: ReadonlyArray<readonly [slot: int, magic: int, value: int]>
}

export type Groove = {
    readonly name: string
    /** the tempo it is made for */
    readonly bpm: int
    readonly knobs: Readonly<Record<string, number>>
    /** in the order of the tracks, an empty one is silent */
    readonly parts: ReadonlyArray<Part>
}

export namespace ZappelGrooves {
    const {Empty, Middle, Steps, Tracks, Drums, pack, pathOf} = ZappelPattern
    const Rattle = 1, Again = 2, Maybe = 3, Every = 4, Climb = 5, Dice = 7, Slide = 8, Bend = 9, Stack = 10, Late = 11, Throw = 12
    const silent: Part = {steps: ""}

    export const All: ReadonlyArray<Groove> = [
        {
            name: "Nachtbus", bpm: 86, knobs: {root: 9, scale: 2, swing: 0.35, pump: 0.25, room: 0.6, echo: 0.55}, parts: [
                {steps: "X.....x...X.....", sound: 6, knobs: {Loose: 0.15}},
                {steps: "....x.......x..o", sound: 3, knobs: {Hall: 0.35}, magic: [[15, Maybe, 3]]},
                {steps: "o.x.o.xox.o.x.xo", knobs: {Loose: 0.4, Level: 0.55}, magic: [[14, Rattle, 0]]},
                {steps: "...o......o..o..", sound: 1, knobs: {Echo: 0.35, Loose: 0.3}, magic: [[13, Every, 0]]},
                {steps: "0_ . . . . . 0' . 4_ . . . . 3 . .", tone: [0.25, 0.3, 0.2, 0.2], magic: [[13, Slide, 3]]},
                {steps: ". . . . 4 . 5 . . . 2_ . . . . .", sound: 1, knobs: {Echo: 0.5, Hall: 0.45}, magic: [[6, Dice, 1], [10, Throw, 4]]},
                {steps: "0 . . 0 . . 0 . . . 0 . 0 . . .", sound: 0, knobs: {Level: 0.45, Echo: 0.5, Loose: 0.3}},
                {steps: "0_ . . . . . . . 3_ . . . . . . .", sound: 2, knobs: {Decay: 0.75, Dark: 0.25}}]
        },
        {
            name: "Kellerclub", bpm: 121, knobs: {root: 5, scale: 1, swing: 0.15, pump: 0.6, room: 0.5, echo: 0.55}, parts: [
                {steps: "X...X...X...X...", sound: 4, knobs: {Loose: 0}},
                {steps: "....x.......x...", sound: 1, knobs: {Hall: 0.3}},
                {steps: "..x...x...x...x.", sound: 1, knobs: {Decay: 0.4}},
                {steps: "o..o..o...o..o.o", sound: 1, knobs: {Loose: 0.25, Echo: 0.2}, magic: [[15, Maybe, 3]]},
                {steps: ". . 0 . . 0' . . . . 0 . . 2' 0' .", tone: [0.3, 0.35, 0.25, 0.2]},
                {steps: ". . . . . . . . . . 4 . . . 3 .", sound: 1, knobs: {Echo: 0.6, Hall: 0.4}, magic: [[10, Every, 0], [14, Every, 0]]},
                silent,
                {steps: "0' . . 0' . . 0' . . . 0' . . . . .", sound: 6, tone: [0.45, 0.3, 0.15, 0.6], knobs: {Attack: 0, Decay: 0.35, Echo: 0.35, Dark: 0.15}}]
        },
        {
            name: "Pausen\u00ADhof", bpm: 90, knobs: {root: 2, scale: 3, swing: 0.5, pump: 0.15, room: 0.35, echo: 0.55}, parts: [
                {steps: "X..x......Xx....", sound: 3},
                {steps: "....X.......X...", sound: 6},
                {steps: "x.x.x.x.x.x.x.xo", sound: 4, knobs: {Loose: 0.3}},
                {steps: ".......o......o.", sound: 2, knobs: {Hall: 0.3}, magic: [[7, Maybe, 4]]},
                {steps: "0_ . . 0' . . . . . . -1 0_ . . . .", sound: 1, tone: [0.1, 0.35, 0.4, 0], knobs: {Dirt: 0.25}},
                {steps: "3' . . 2' . 0 . . . . . . . . . .", sound: 0, tone: [0.6, 0.6, 0, 0.5], knobs: {Echo: 0.4}},
                silent,
                {steps: ". . . . . . . . 0_ . . . . . . .", sound: 0, tone: [0.6, 0.3, 0.1, 0.7], knobs: {Attack: 0, Decay: 0.6}, magic: [[8, Every, 0]]}]
        },
        {
            name: "Wüsten\u00ADzug", bpm: 98, knobs: {root: 4, scale: 4, swing: 0.2, pump: 0.2, room: 0.65, echo: 0.55}, parts: [
                {steps: "X.....x.X.......", sound: 2, knobs: {Decay: 0.4}},
                {steps: "....o.......o...", sound: 2, knobs: {Hall: 0.35}},
                {steps: "xooxooxooxooxoxo", sound: 2, knobs: {Loose: 0.3}},
                {steps: "..x..x....x.xx..", sound: 1, knobs: {Loose: 0.25, Hall: 0.2}, magic: [[13, Bend, 5]]},
                {steps: "0 . . 0' . . 0 . 0 . . 1' . . 0 .", tone: [0.3, 0.3, 0.35, 0.15]},
                {steps: "4_ . . 5' 4' . 3 . 2_ . . 1 . . 0_ .", sound: 5, tone: [0.45, 0.1, 0.35, 0.3], knobs: {Hall: 0.5, Echo: 0.25}, magic: [[8, Slide, 1], [14, Bend, 4]]},
                silent,
                {steps: "0_ . . . . . . . . . . . 1_ . . .", sound: 2, knobs: {Level: 0.5}}]
        },
        {
            name: "Regen\u00ADfenster", bpm: 72, knobs: {root: 0, scale: 5, swing: 0, pump: 0, room: 0.9, echo: 0.7}, parts: [
                {steps: "o.........o.....", sound: 2, knobs: {Dark: 0.3}},
                silent,
                {steps: "..o...o...o..o..", sound: 2, knobs: {Hall: 0.5, Level: 0.4, Loose: 0.6}, magic: [[13, Maybe, 3]]},
                {steps: ".....o......o...", sound: 3, knobs: {Hall: 0.7, Echo: 0.6, Level: 0.45, Length: 13}, magic: [[5, Dice, 3], [12, Maybe, 3]]},
                {steps: "0_ . . . . . . . . . . . . . . .", sound: 2, tone: [0.1, 0.1, 0, 0], knobs: {Attack: 0.35, Decay: 0.8}},
                {steps: "4 . . . 6? . . 2 . . . 5? . . . .", sound: 1, tone: [0.35, 0.3, 0.5, 0], knobs: {Hall: 0.7, Echo: 0.6, Length: 15, Decay: 0.7}, magic: [[4, Dice, 2], [11, Maybe, 3]]},
                {steps: "0 . 0 . 0 . 0 . 0 . 0 . 0 . 0 .", sound: 0, knobs: {Level: 0.35, Hall: 0.6, Loose: 0.5, Speed: 1}},
                {steps: "0_ . . . . . . . . . . . . . . .", sound: 2, knobs: {Attack: 0.6, Decay: 0.95, Hall: 0.6}, magic: [[0, Climb, 1]]}]
        },
        {
            name: "Roboter\u00ADdisko", bpm: 116, knobs: {root: 7, scale: 1, swing: 0, pump: 0.45, room: 0.4, echo: 0.35}, parts: [
                {steps: "X...X...X...X..x", sound: 1},
                {steps: "....X.......X..o", sound: 1, magic: [[15, Rattle, 1]]},
                {steps: "x.X.x.X.x.X.x.X.", sound: 0},
                {steps: "..x..x..x..x..x.", sound: 2, knobs: {Level: 0.45, Echo: 0.25}},
                {steps: "0' 0' 7' 0' 0' 0' 7' 0' -2' -2' 5' -2' -1' -1' 6' -1'", sound: 4, tone: [0.3, 0.2, 0, 0], knobs: {Dirt: 0.25}},
                {steps: "4 . . . 2 . 3 . 0_ . . . . . . .", sound: 3, tone: [0.1, 0.5, 0.05, 0.3], knobs: {Echo: 0.35, Decay: 0.6}, magic: [[8, Slide, 3]]},
                {steps: "0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0", sound: 4, tone: [0.7, 0.1, 0, 0], knobs: {Level: 0.35, Echo: 0.4}},
                {steps: ". . . . 0' . . . . . . . -2' . . .", sound: 6, knobs: {Attack: 0, Decay: 0.4}}]
        },
        {
            name: "Wald\u00ADlichtung", bpm: 94, knobs: {root: 2, scale: 0, swing: 0.3, pump: 0.1, room: 0.7, echo: 0.55}, parts: [
                {steps: "X......x..X.....", knobs: {Dark: 0.2}},
                {steps: "....o.......o...", sound: 3, knobs: {Hall: 0.4}},
                {steps: "x.o.x.o.x.o.x.oo", sound: 7, knobs: {Loose: 0.4}},
                {steps: "...x..x....x....", sound: 3, knobs: {Echo: 0.4, Loose: 0.3}, magic: [[6, Late, 2]]},
                {steps: "0_ . . . . . . 2 3_ . . . . . 1 .", sound: 0, tone: [0.35, 0.15, 0, 0.6]},
                {steps: "4 . 2 . . 4 . . 5_ . . . 3 . . .", sound: 5, knobs: {Hall: 0.55, Echo: 0.35}, magic: [[5, Every, 0], [12, Bend, 4]]},
                {steps: "0 . 0 0 . 0 . 0 0 . 0 . 0 . 0 0", sound: 0, tone: [0.65, 0.4, 0.05, 0.55], knobs: {Level: 0.45, Loose: 0.3}},
                {steps: "0_ . . . . . . . 3_ . . . . . . .", sound: 2, tone: [0.35, 0.6, 0.2, 0.25]}]
        },
        {
            name: "Uhrwerk", bpm: 124, knobs: {root: 11, scale: 1, swing: 0, pump: 0.5, room: 0.45, echo: 0.55}, parts: [
                {steps: "X...X...X...X...", sound: 5},
                {steps: "....o.....", sound: 3, knobs: {Length: 10, Hall: 0.3}},
                {steps: "x.xx.x.", sound: 0, knobs: {Length: 7}},
                {steps: "x..x.", sound: 3, knobs: {Length: 5, Echo: 0.35, Level: 0.45}},
                {steps: "0' . 0 . . 0' . 0' 0 . . 0' . 2' . .", tone: [0.25, 0.45, 0.45, 0.1], magic: [[13, Climb, 2]]},
                {steps: "0 . . 4 . . . 2 . . .", sound: 1, knobs: {Length: 11, Echo: 0.55, Hall: 0.35}, magic: [[3, Stack, 2]]},
                {steps: "0 . 0 0 . 0", sound: 6, tone: [0.3, 0.45, 0.4, 0.2], knobs: {Length: 6, Level: 0.4}},
                {steps: "0' . . . . . 0' . . . . . . . . .", sound: 2, knobs: {Attack: 0.1, Decay: 0.55, Echo: 0.4}, magic: [[6, Throw, 5]]}]
        },
        {
            name: "Seifen\u00ADblasen", bpm: 104, knobs: {root: 5, scale: 3, swing: 0.25, pump: 0.2, room: 0.6, echo: 0.55}, parts: [
                {steps: "X.....X...x.....", sound: 3},
                {steps: "....x.......x...", sound: 2},
                {steps: "x..x..x.x..x..x.", sound: 0, knobs: {Level: 0.45}},
                {steps: "o.o...o..o......", sound: 7, magic: [[2, Dice, 4], [9, Rattle, 2]]},
                {steps: "0 . . . . . 0' . 2 . . . . . -1 .", sound: 5, tone: [0.15, 0, 0.1, 0.3]},
                {steps: "3 . 4 . 5' . . 4' . 2 . . . . . .", sound: 4, tone: [0.35, 0.1, 0, 0.25], knobs: {Echo: 0.5}, magic: [[9, Again, 1]]},
                {steps: "0 0 . 0 0 . 0 . 0 0 . 0 0 . 0 .", sound: 1, tone: [0.35, 0.2, 0.2, 0], knobs: {Octave: 1, Level: 0.35, Hall: 0.5}},
                {steps: "0_ . . . . . . . 2_ . . . . . . .", sound: 2, knobs: {Level: 0.5}}]
        }
    ]

    const drumWord = (char: string): int => char === "." || char === "" ? 0 : pack({...Empty, on: true, loudness: char === "X" ? 2 : char === "o" ? 1 : 0})
    const noteWord = (text: string): int => {
        if (text === "." || text === "") {return 0}
        return pack({
            ...Empty, on: true, place: Middle + parseInt(text, 10), loudness: text.includes("!") ? 2 : text.includes("?") ? 1 : 0,
            length: text.includes("_") ? 2 : text.includes("'") ? 1 : 0
        })
    }

    /** the sixteen words of a part */
    export const wordsOf = ({steps, magic}: Part, track: int): ReadonlyArray<int> => {
        const words = ZappelPattern.isDrum(track) ? Array.from(steps, drumWord) : steps.split(" ").map(noteWord)
        return Array.from({length: Steps}, (_, slot) => {
            const word = words.at(slot) ?? 0
            const [, kind, value] = magic?.find(([at]) => at === slot) ?? []
            return isDefined(kind) && isDefined(value) ? pack({...ZappelPattern.unpack(word), magic: kind, value}) : word
        })
    }

    /** the knobs a part sets, a mute is taken back */
    export const knobsOf = ({sound, tone, knobs}: Part, track: int): Readonly<Record<string, number>> => {
        const kind = sound ?? Number(ZappelDefaults[pathOf(track, "Sound")])
        const {start} = ZappelLabels.Tracks[track].sounds[kind]
        const named = {Sound: kind, ...Object.fromEntries(["ToneA", "ToneB", "ToneC", "ToneD"].map((name, index) => [name, (tone ?? start)[index]])), ...knobs}
        return Object.fromEntries(Object.entries(named).map(([name, value]) => [pathOf(track, name), value]))
    }

    /** writes the steps into the chosen idea, the sounds are for all of them */
    export const apply = (context: PluginEditorContext, {knobs, parts}: Groove): void => context.edit(() => {
        const {parameters} = context
        const all: Record<string, number | boolean> = {...ZappelDefaults, ...knobs, ...Object.assign({}, ...parts.map(knobsOf))}
        const kept = ["volume", "patternIndex", "chain"]
        Object.entries(all).filter(([name]) => !kept.includes(name)).forEach(([name, value]) => typeof value === "boolean"
            ? parameters.boolean(name).setValue(value) : parameters.number(name).setValue(value))
        Array.from({length: Tracks}, (_, track) => ZappelPattern.setLane(context, track, wordsOf(parts[track] ?? silent, track)))
        ZappelPattern.setLane(context, ZappelPattern.TrickLane, Array.from({length: Steps}, () => 0))
    })

    export const menu = (context: PluginEditorContext): ReadonlyArray<PluginEditorContext.MenuEntry> =>
        All.map(groove => ({label: `${groove.name} (${groove.bpm} BPM)`, action: () => apply(context, groove)}))

    type Random = () => number
    const pick = <T, >(random: Random, values: ReadonlyArray<T>): T => values[Math.floor(random() * values.length)]
    // as evenly as sixteen steps allow, turned by some
    const even = (hits: int, turn: int): ReadonlyArray<boolean> => Array.from({length: Steps}, (_, slot) => ((slot + turn) * hits) % Steps < hits)

    /** a new line for one track */
    export const dice = (random: Random, track: int): ReadonlyArray<int> => {
        const some = (chance: number): boolean => random() < chance
        const drum = (steps: string): ReadonlyArray<int> => wordsOf({steps}, track)
        const spice = (words: ReadonlyArray<int>, chance: number, kinds: ReadonlyArray<readonly [int, int]>): ReadonlyArray<int> => words.map((word, slot) => {
            if (word === 0 || slot === 0 || !some(chance)) {return word}
            const [magic, value] = pick(random, kinds)
            return pack({...ZappelPattern.unpack(word), magic, value})
        })
        const line = (rhythm: ReadonlyArray<boolean>, next: (slot: int) => int): ReadonlyArray<int> =>
            rhythm.map((on, slot) => on ? pack({...Empty, on, place: Middle + next(slot), length: some(0.3) ? 1 : 0}) : 0)
        switch (track) {
            case 0: return drum(pick(random, ["X...X...X...X...", "X.....x...X.....", "X..x......X.....", "X.....X...x..x..", "X...X...X...X.x.", "X.......X.x....."]))
            case 1: return spice(drum(pick(random, ["....x.......x...", "....x.......x..o", "....x..o.o..x...", "........x......."])), 0.25, [[Rattle, 0], [Maybe, 3], [Throw, 3]])
            case 2: return spice(drum(pick(random, ["x.x.x.x.x.x.x.x.", "..x...x...x...x.", "xoxoxoxoxoxoxoxo", "x..x..x.x..x..x.", "o.x.o.xox.o.x.xo"])), 0.12, [[Rattle, 0], [Rattle, 2], [Maybe, 2]])
            case 3: return spice(even(pick(random, [3, 5, 7]), Math.floor(random() * Steps)).map(on => on ? pack({...Empty, on, loudness: some(0.6) ? 1 : 0}) : 0),
                0.3, [[Dice, 3], [Maybe, 3], [Every, 0], [Late, 2]])
            case 4: {
                const other = pick(random, [-3, -2, 2, 3, 4])
                return spice(line(pick(random, [even(4, 0), even(5, 0), even(6, 0), even(7, 2), even(3, 0)]), slot => slot < 8 || some(0.3) ? 0 : some(0.6) ? other : 0),
                    0.2, [[Slide, 2], [Climb, 1], [Stack, 2]])
            }
            case 5: {
                const state = {place: pick(random, [0, 2, 4])}
                const rhythm = pick(random, [3, 4, 5, 6])
                return spice(line(even(rhythm, Math.floor(random() * 6)).map((on, slot) => on && (slot < 12 || some(0.5))), () => {
                    const place = state.place
                    state.place = Math.max(-2, Math.min(7, place + pick(random, [-2, -1, -1, 1, 1, 2])))
                    return place
                }), 0.35, [[Dice, 1], [Every, 0], [Slide, 1], [Throw, 4], [Bend, 4], [Stack, 1]])
            }
            case 6: return line(even(pick(random, [6, 8, 9, 11, 16]), 0), () => 0)
            default: {
                const [first, second] = pick(random, [[0, 3], [0, -2], [0, 4], [0, 2], [0, -3], [0, 1]])
                return Array.from({length: Steps}, (_, slot) => slot % 8 === 0 ? pack({...Empty, on: true, place: Middle + (slot === 0 ? first : second), length: 2}) : 0)
            }
        }
    }

    /** an idea nobody has heard: the sounds of one, new steps for all tracks and sometimes another key */
    export const surprise = (context: PluginEditorContext): void => context.edit(() => {
        apply(context, pick(Math.random, All))
        context.parameters.number("root").setValue(Math.floor(Math.random() * 12))
        Array.from({length: Tracks}, (_, track) => {
            const keep = track >= Drums && Math.random() < 0.2
            context.parameters.number(pathOf(track, "Length")).setValue(Math.random() < 0.12 && track > 0 ? 12 : Steps)
            ZappelPattern.setLane(context, track, keep ? Array.from({length: Steps}, () => 0) : dice(Math.random, track))
        })
    })
}
