import css from "./MurmelMarble.sass?inline"
import {int, isDefined} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {MurmelLabels} from "./MurmelLabels"
import {MurmelPainter} from "./MurmelPainter"

const className = Html.adoptStyleSheet(css, "MurmelMarble")

/** one of the four coloured marbles that are the knobs, its size follows the font */
export const MurmelMarble = ({lifecycle, parameters, ui}: PluginEditorContext, index: int, path: string, {label, steps}: MurmelLabels.Knob): HTMLElement => {
    const parameter = parameters.number(path)
    const value: HTMLElement = <span className="value"/>
    const ring: HTMLElement = <div className="ring"><div className="marble"><div className="pointer"/></div></div>
    const element: HTMLElement = <div className={className}><span className="label">{label}</span>{ui.parameter(ring, parameter)}{value}</div>
    element.style.setProperty("--marble", MurmelPainter.Colors[index])
    lifecycle.own(parameter.catchupAndSubscribe(owner => {
        const turn = owner.getUnitValue()
        const {value: print, unit} = owner.getPrintValue()
        element.style.setProperty("--turn", turn.toFixed(4))
        value.textContent = isDefined(steps) ? MurmelLabels.stepOf(steps, turn) : `${print} ${unit}`
    }))
    return element
}
