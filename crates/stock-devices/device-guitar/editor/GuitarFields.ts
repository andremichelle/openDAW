import {
    int,
    MutableObservableValue,
    ObservableValue,
    Observer,
    Provider,
    Subscription,
    Terminable,
    Terminator
} from "@opendaw/lib-std"
import {Guitar} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {GuitarPatterns} from "./GuitarPatterns"

// values the editor reads from Guitar's fields
export namespace GuitarFields {
    // the open strings of the playing tuning, a custom tuning from the notes
    export const openStrings = ({parameters, fields}: PluginEditorContext): Guitar.Tuning =>
        Guitar.openStrings(parameters.number("tuning").getControlledValue(),
            Array.from({length: Guitar.Strings}, (_, string) => fields.number(`notes.${string}`).getValue()))

    // the length of the shown slot, following `current`; a change is one undo step and makes the pattern custom
    export const lengthModel = (context: PluginEditorContext, current: ObservableValue<int>,
                                pattern: Provider<GuitarPatterns.Pattern>): MutableObservableValue<number> => {
        const model: MutableObservableValue<number> = {
            getValue: () => pattern().length.getValue(),
            setValue: (value: number) => context.edit(() => GuitarPatterns.setLength(pattern(), value)),
            subscribe: (observer: Observer<ObservableValue<number>>): Subscription => {
                const inner = new Terminator()
                const bind = () => {
                    inner.terminate()
                    inner.own(pattern().length.subscribe(() => observer(model)))
                }
                bind()
                const slot = current.subscribe(() => {
                    bind()
                    observer(model)
                })
                return Terminable.many(slot, inner)
            },
            catchupAndSubscribe: (observer: Observer<ObservableValue<number>>): Subscription => {
                observer(model)
                return model.subscribe(observer)
            }
        }
        return model
    }
}
