import css from "./KeyChoice.sass?inline"
import {int, MutableObservableValue, Procedure, Terminator} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"

const className = Html.adoptStyleSheet(css, "KeyChoice")

/** touch sized keys choosing one of `names`, the value is the index */
export namespace KeyChoice {
    const build = (names: ReadonlyArray<string>, setup: (key: HTMLElement, index: int) => void):
        { element: HTMLElement, select: Procedure<int> } => {
        const keys = names.map((name, index): HTMLElement => {
            const key: HTMLElement = <div className="key">{name}</div>
            setup(key, index)
            return key
        })
        return {
            element: <div className={className}>{keys}</div>,
            select: selected => keys.forEach((key, index) => key.classList.toggle("selected", index === selected))
        }
    }

    export const ofValue = (lifecycle: Terminator, model: MutableObservableValue<int>, names: ReadonlyArray<string>): HTMLElement => {
        const {element, select} = build(names, (key, index) =>
            lifecycle.own(Events.subscribe(key, "click", () => model.setValue(index))))
        lifecycle.own(model.catchupAndSubscribe(owner => select(owner.getValue())))
        return element
    }

    /** with the automation menu of the parameter */
    export const ofParameter = ({lifecycle, ui}: PluginEditorContext, parameter: PluginEditorContext.Parameter<number>,
                                names: ReadonlyArray<string>): HTMLElement => {
        const {element, select} = build(names, (key, index) => lifecycle.own(ui.choice(key, parameter, index)))
        lifecycle.own(parameter.catchupAndSubscribe(owner => select(owner.getValue())))
        return ui.parameter(element, parameter, {change: false})
    }
}
