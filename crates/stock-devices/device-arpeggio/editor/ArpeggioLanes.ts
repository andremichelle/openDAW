import {clamp, int} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"

// The lanes of Arpeggio's steps: a step list each, addressed by path ("stepGates.3")
export namespace ArpeggioLanes {
    export const StepCount = 64
    export const Note = 0
    export const Rest = 1
    export const Tie = 2
    export const Chord = 3
    export const Kinds: ReadonlyArray<string> = ["note", "rest", "tie", "chord"]
    export const KindLabels: ReadonlyArray<string> = ["Note", "Rest", "Tie", "Chord"]

    export type Spec = {
        readonly label: string
        readonly min: int
        readonly max: int
        readonly bipolar: boolean
        readonly discrete: boolean
        readonly mark?: int
        readonly list: string
        readonly ratio: (value: int) => number
        readonly fromRatio: (ratio: number) => int
        readonly format: (value: int) => string
    }

    const spec = (label: string, min: int, max: int, list: string,
                  format: (value: int) => string, options: { bipolar?: boolean, discrete?: boolean, mark?: int } = {}): Spec => ({
        label, min, max, list, format,
        bipolar: options.bipolar ?? false,
        discrete: options.discrete ?? false,
        mark: options.mark,
        ratio: (value: int) => (clamp(value, min, max) - min) / (max - min),
        fromRatio: (ratio: number) => Math.round(min + clamp(ratio, 0.0, 1.0) * (max - min))
    })

    const percent = (value: int) => `${value}%`
    const signed = (value: int) => value > 0 ? `+${value}` : `${value}`

    export const Values: ReadonlyArray<Spec> = [
        spec("Velocity", 0, 100, "stepVelocities", percent),
        spec("Gate", 0, 200, "stepGates", percent, {mark: 100}),
        spec("Pitch", -12, 12, "stepTransposes", signed, {bipolar: true, discrete: true}),
        spec("Octave", -2, 2, "stepOctaves", signed, {bipolar: true, discrete: true}),
        spec("Chance", 0, 100, "stepChances", percent),
        spec("Ratchet", 1, 7, "stepRatchets", value => String(value), {discrete: true})
    ]

    const Defaults: ReadonlyArray<int> = [Note, 100, 100, 0, 0, 100, 1]

    const Lists: ReadonlyArray<string> = ["stepKinds", "stepVelocities", "stepGates", "stepTransposes", "stepOctaves",
        "stepChances", "stepRatchets"]

    export const field = ({fields}: PluginEditorContext, list: string, index: int) => fields.number(`${list}.${index}`)

    // rotates every lane within the pattern length, positive moves the steps to the left
    export const rotate = (context: PluginEditorContext, offset: int): void => {
        const length = context.fields.number("patternLength").getValue()
        Lists.forEach(list => {
            const steps = Array.from({length}, (_, index) => field(context, list, index))
            const values = steps.map(step => step.getValue())
            steps.forEach((step, index) => step.setValue(values[(index + offset + length) % length]))
        })
    }

    export const clear = (context: PluginEditorContext): void => Lists.forEach((list, lane) => {
        for (let index = 0; index < StepCount; index++) {field(context, list, index).setValue(Defaults[lane])}
    })
}
