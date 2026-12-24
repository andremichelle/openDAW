import css from "./Marble.sass?inline"
import {isDefined} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {MarbleKnob} from "./MarbleKnob"

const className = Html.adoptStyleSheet(css, "Marble")

/** a coloured marble that is a knob, its size follows the font, the page sets --shell to its own color */
export const Marble = ({lifecycle, parameters, ui}: PluginEditorContext, color: string, path: string, {label, steps}: MarbleKnob): HTMLElement => {
    const parameter = parameters.number(path)
    const value: HTMLElement = <span className="value"/>
    const ring: HTMLElement = <div className="ring"><div className="marble"><div className="pointer"/></div></div>
    const element: HTMLElement = <div className={className}><span className="label">{label}</span>{ui.parameter(ring, parameter)}{value}</div>
    element.style.setProperty("--marble", color)
    lifecycle.own(parameter.catchupAndSubscribe(owner => {
        const turn = owner.getUnitValue()
        const {value: print, unit} = owner.getPrintValue()
        element.style.setProperty("--turn", turn.toFixed(4))
        value.textContent = isDefined(steps) ? MarbleKnob.stepOf(steps, turn) : `${print} ${unit}`
    }))
    return element
}
