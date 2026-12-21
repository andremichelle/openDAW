import {
    clamp, Func, int, MutableObservableValue, ObservableValue, Observer, Option, Subscription, Terminable, Terminator
} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {CubedPatternData} from "./CubedPatternData"
import {CubedRandomize, CubedRandomizeOptions} from "./CubedRandomize"
import {CubedStep} from "./CubedStep"

// the pattern the editor shows and changes, the one the pattern index selects; every write inside the caller's edit
export namespace CubedPatterns {
    export const Count = 16
    const DefaultStep = CubedStep.pack({note: CubedStep.DefaultNote, active: false, slide: false, accent: false})

    export const current = ({fields}: PluginEditorContext): int => fields.number("patternIndex").getValue()
    export const lengthOf = ({fields}: PluginEditorContext, pattern: int) => fields.number(`patterns.${pattern}.length`)
    export const stepOf = ({fields}: PluginEditorContext, pattern: int, index: int) =>
        fields.number(`patterns.${pattern}.steps.${index}`)
    const steps = (context: PluginEditorContext) => {
        const pattern = current(context)
        return Array.from({length: CubedPatternData.MaxSteps}, (_, index) => stepOf(context, pattern, index))
    }

    export const read = (context: PluginEditorContext): CubedPatternData => {
        const length = lengthOf(context, current(context)).getValue()
        return {length, steps: steps(context).slice(0, length).map(field => CubedStep.unpack(field.getValue()))}
    }

    export const write = (context: PluginEditorContext, {length, steps: values}: CubedPatternData): void => {
        const fields = steps(context)
        const used = Math.min(values.length, fields.length)
        fields.forEach((field, index) => field.setValue(index < used ? CubedStep.pack(values[index]) : DefaultStep))
        lengthOf(context, current(context)).setValue(clamp(length, 1, fields.length))
    }

    // false when the transform refuses, steps past the new length stay untouched
    export const transform = (context: PluginEditorContext, procedure: Func<CubedPatternData, Option<CubedPatternData>>): boolean =>
        procedure(read(context)).match({
            none: () => false,
            some: ({length, steps: values}) => {
                steps(context).slice(0, length).forEach((field, index) => field.setValue(CubedStep.pack(values[index])))
                lengthOf(context, current(context)).setValue(length)
                return true
            }
        })

    export const clear = (context: PluginEditorContext): void => steps(context).forEach(field => field.setValue(DefaultStep))

    export const randomize = (context: PluginEditorContext, options: CubedRandomizeOptions): void => {
        const length = lengthOf(context, current(context)).getValue()
        const values = CubedRandomize.steps(options, length)
        steps(context).forEach((field, index) => field.setValue(index < length ? values[index] : DefaultStep))
    }

    export const rotate = (context: PluginEditorContext, offset: int): void => {
        const length = lengthOf(context, current(context)).getValue()
        const fields = steps(context).slice(0, length)
        const values = fields.map(field => field.getValue())
        fields.forEach((field, index) => field.setValue(values[(index + offset + length) % length]))
    }

    // the length of the shown pattern, following the pattern index; a change is one undo step
    export const lengthModel = (context: PluginEditorContext): MutableObservableValue<number> => {
        const field = () => lengthOf(context, current(context))
        const model: MutableObservableValue<number> = {
            getValue: () => field().getValue(),
            setValue: (value: number) => context.edit(() => field().setValue(value)),
            subscribe: (observer: Observer<ObservableValue<number>>): Subscription => {
                const inner = new Terminator()
                const bind = () => {
                    inner.terminate()
                    inner.own(field().subscribe(() => observer(model)))
                }
                bind()
                const index = context.fields.number("patternIndex").subscribe(() => {
                    bind()
                    observer(model)
                })
                return Terminable.many(index, inner)
            },
            catchupAndSubscribe: (observer: Observer<ObservableValue<number>>): Subscription => {
                observer(model)
                return model.subscribe(observer)
            }
        }
        return model
    }
}
