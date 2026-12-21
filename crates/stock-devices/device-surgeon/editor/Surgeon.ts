import {Arrays, Func, int, isDefined, ValueMapping} from "@opendaw/lib-std"
import {SurgeonModel} from "./SurgeonModel"

// Surgeon's values by box key and field name, the sound in the order of the model
export namespace Surgeon {
    export const PatternCount = 8
    export const LaneCount = 4
    export const Off = -1
    export const StateAddress = 0xFFF
    export const LaneNames: ReadonlyArray<string> = ["A", "B", "C", "D"]

    export type Spec = { readonly key: int, readonly name: string, readonly field: string }

    const spec = (key: int, name: string, field: string): Spec => ({key, name, field})

    export const Rate = spec(1, "Rate", "rate")
    export const Pitch: ReadonlyArray<Spec> = [
        spec(3, "Seed", "seed"), spec(2, "Steps", "steps"), spec(4, "Mutate", "mutate"), spec(5, "Range", "range"),
        spec(6, "Density", "density"), spec(7, "Tie", "tie"), spec(8, "Slide", "slide"), spec(9, "Accent", "accent")
    ]
    // per lane: steps, seed, mutate
    export const Lanes: ReadonlyArray<ReadonlyArray<Spec>> = Arrays.create(lane => [
        spec(10 + lane * 3, `${LaneNames[lane]} Steps`, `lane${LaneNames[lane]}Steps`),
        spec(11 + lane * 3, `${LaneNames[lane]} Seed`, `lane${LaneNames[lane]}Seed`),
        spec(12 + lane * 3, `${LaneNames[lane]} Mutate`, `lane${LaneNames[lane]}Mutate`)
    ], LaneCount)
    export const Sound: ReadonlyArray<Spec> = [
        ["Ratio 1", "firstRatio"], ["Feedback", "feedback"], ["Ratio 2", "secondRatio"], ["Depth 2", "secondDepth"],
        ["Wave", "wave"], ["Depth", "depth"], ["Strike", "strike"], ["Strike Dec", "strikeDecay"], ["Fold", "fold"],
        ["Fold Place", "foldPlace"], ["Length", "length"], ["Held", "held"], ["Sine Gain", "sineGain"],
        ["Sine Pitch", "sinePitch"], ["Glide", "glide"], ["Velocity", "velocity"]
    ].map(([name, field], index) => spec(30 + index, name, field))
    // per sound parameter: one amount per lane
    export const Amounts: ReadonlyArray<ReadonlyArray<Spec>> = Sound.map((sound, index) => Arrays.create(lane =>
        spec(100 + index * 4 + lane, `${sound.name} ${LaneNames[lane]}`, `${sound.field}${LaneNames[lane]}`), LaneCount))
    export const Restart = spec(22, "Restart", "restart")
    export const Offset = spec(23, "Offset", "offset")
    export const All: ReadonlyArray<Spec> = [Rate, ...Pitch, ...Lanes.flat(), ...Sound, ...Amounts.flat(), Restart, Offset]

    // the loops as the model reads them: sound positions between 0 and 1 by `mapping`, switches in the middle of their slot
    export const modelOf = (get: Func<Spec, number>, mapping: Func<Spec, ValueMapping<number>>): SurgeonModel.Pattern => {
        const value = (key: int): number => get(All.find(entry => entry.key === key) ?? Rate)
        return {
            rate: get(Rate),
            restart: get(Restart),
            offset: get(Offset),
            pitch: {
                steps: value(2), seed: value(3), mutate: value(4), range: value(5), density: value(6), tie: value(7),
                slide: value(8), accent: value(9)
            },
            lanes: Lanes.map(([steps, seed, mutate]) => ({steps: get(steps), seed: get(seed), mutate: get(mutate)})),
            base: Sound.map((entry, index) => isDefined(SurgeonModel.Params[index].choices)
                ? SurgeonModel.unitOf(SurgeonModel.Params[index], get(entry) + 0.5) : mapping(entry).x(get(entry))),
            amounts: Amounts.map(row => row.map(get))
        }
    }

    // every value of a model pattern by its spec, in box units
    export const valuesOf = ({rate, pitch, lanes, base, amounts, restart, offset}: SurgeonModel.Pattern,
                             mapping: Func<Spec, ValueMapping<number>>): ReadonlyArray<readonly [Spec, number]> => {
        const at = (key: int): Spec => All.find(entry => entry.key === key) ?? Rate
        return [
            [Rate, rate], [at(2), pitch.steps], [at(3), pitch.seed], [at(4), pitch.mutate], [at(5), pitch.range],
            [at(6), pitch.density], [at(7), pitch.tie], [at(8), pitch.slide], [at(9), pitch.accent],
            ...lanes.flatMap(({steps, seed, mutate}, lane): Array<readonly [Spec, number]> =>
                [[Lanes[lane][0], steps], [Lanes[lane][1], seed], [Lanes[lane][2], mutate]]),
            ...Sound.map((entry, index): readonly [Spec, number] => {
                const {choices} = SurgeonModel.Params[index]
                return [entry, isDefined(choices)
                    ? Math.min(Math.floor(SurgeonModel.valueOf(SurgeonModel.Params[index], base[index])), choices.length - 1)
                    : mapping(entry).y(base[index])]
            }),
            ...amounts.flatMap((row, index) => row.map((amount, lane): readonly [Spec, number] => [Amounts[index][lane], amount])),
            [Restart, restart], [Offset, offset]
        ]
    }
}
