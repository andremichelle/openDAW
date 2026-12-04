import css from "./NoteFilterEditor.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"

const className = Html.adoptStyleSheet(css, "NoteFilterEditor")

// Note Filter's controls area: the passing key range, and a transpose or a fixed key chosen by Set
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters} = context
    const factory = DefaultFactory.of(context)
    const [min, max, transpose, key] = ["min", "max", "transpose", "key"].map(name => parameters.number(name))
    const set = parameters.boolean("set")
    const input = (parameter: PluginEditorContext.Parameter<number>) => factory.parameterLabel(parameter, {align: "end", flyout: true})
    const row = (parameter: PluginEditorContext.Parameter<number>) => [<div className="name">{parameter.name}</div>, input(parameter)]
    const valueName: HTMLElement = <div className="name"/>
    const transposeInput: HTMLElement = <div className="swap">{input(transpose)}</div>
    const keyInput: HTMLElement = <div className="swap">{input(key)}</div>
    lifecycle.own(set.catchupAndSubscribe(owner => {
        const isSet = owner.getValue()
        valueName.textContent = isSet ? key.name : transpose.name
        transposeInput.classList.toggle("inactive", isSet)
        keyInput.classList.toggle("inactive", !isSet)
    }))
    return (
        <div className={className}>
            <div className="parameter-stack filter">
                <div className="label">Filter</div>
                {row(min)}
                {row(max)}
            </div>
            <div className="parameter-stack transpose">
                <div className="label">Transpose</div>
                <div className="name">{set.name}</div>
                {factory.checkbox(set, {icon: "Checkbox"}, {framed: false, color: "shadow", activeColor: "green", pointer: false})}
                {valueName}
                <div className="swaps">
                    {transposeInput}
                    {keyInput}
                </div>
            </div>
        </div>
    )
}
