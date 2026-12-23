import {int} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {KesselVoices} from "./KesselVoices"

export type KesselExample = { readonly name: string, readonly lanes: Readonly<Record<string, string>> }

/** a step is an int32 of one bit a lane, the voices first and the accent after them */
export namespace KesselPattern {
    export const Count = 16
    export const MaxSteps = 32
    export const StepPulses = 240

    export const Examples: ReadonlyArray<KesselExample> = [
        {name: "Electro", lanes: {BD: "x.....x...x.....", SD: "....x.......x...", CP: "............x...", CB: "..x..x..x..x..x.", CH: "xxxxxxxxxxxxxxxx", AC: "x...x...x...x..."}},
        {name: "House", lanes: {BD: "x...x...x...x...", CP: "....x.......x...", OH: "..x...x...x...x.", CH: "xx.xxx.xxx.xxx.x", RS: "...x..x....x....", AC: "x.......x......."}},
        {name: "Slow Bounce", lanes: {BD: "x......x..x.....", SD: "........x.......", CH: "x.x.x.xxx.x.x.x.", OH: "..............x.", CB: "......x.........", AC: "x.......x......."}},
        {name: "Congas", lanes: {BD: "x.......x.x.....", RS: "x..x..x...x.x...", LT: "......xx......xx", MT: "...x.......x....", HT: "..x...........x.", CH: "x.x.x.x.x.x.x.x.", AC: "x...........x..."}}
    ]

    export const has = (word: int, lane: int): boolean => ((word >> lane) & 1) === 1
    export const write = (word: int, lane: int, value: boolean): int => value ? word | (1 << lane) : word & ~(1 << lane)

    export const parse = ({lanes}: KesselExample): ReadonlyArray<int> => Array.from({length: 16}, (_, step) =>
        [...KesselVoices.All.map(({short}) => short), "AC"].reduce((word, short, lane) =>
            lanes[short]?.charAt(step) === "x" ? write(word, lane, true) : word, 0))

    /** the step nearest to `position`, for hits played in while the pattern runs */
    export const nearestStep = (position: number, length: int): int =>
        ((Math.round(position / StepPulses) % length) + length) % length

    export const current = ({fields}: PluginEditorContext): int => fields.number("patternIndex").getValue()
    export const lengthOf = (context: PluginEditorContext) => context.fields.number(`patterns.${current(context)}.length`)
    export const stepOf = (context: PluginEditorContext, step: int) =>
        context.fields.number(`patterns.${current(context)}.steps.${step}`)
    export const words = (context: PluginEditorContext): ReadonlyArray<int> =>
        Array.from({length: MaxSteps}, (_, step) => stepOf(context, step).getValue())

    export const setHit = (context: PluginEditorContext, step: int, lane: int, value: boolean, mark: boolean): void =>
        context.edit(() => {
            const field = stepOf(context, step)
            field.setValue(write(field.getValue(), lane, value))
        }, mark)

    /** inside an edit, steps after `values` are cleared */
    export const replace = (context: PluginEditorContext, values: ReadonlyArray<int>, length: int): void => {
        Array.from({length: MaxSteps}, (_, step) => stepOf(context, step).setValue(values[step] ?? 0))
        lengthOf(context).setValue(length)
    }

    export const notes = (context: PluginEditorContext): ReadonlyArray<PluginEditorContext.Note> => {
        const {parameters} = context
        const accent = parameters.number("accent").getValue()
        return words(context).slice(0, lengthOf(context).getValue()).flatMap((word, step) => KesselVoices.All
            .flatMap(({keys, sound}, lane) => has(word, lane) ? [{
                position: step * StepPulses, duration: StepPulses / 2,
                pitch: keys[sound !== undefined && parameters.number(sound.path).getValue() === 1 ? 1 : 0],
                velocity: KesselVoices.PlainVelocity + (has(word, KesselVoices.Accent) ? (1 - KesselVoices.PlainVelocity) * accent : 0)
            }] : []))
    }
}
