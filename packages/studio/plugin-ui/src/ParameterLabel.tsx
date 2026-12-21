import css from "./ParameterLabel.sass?inline"
import {Lifecycle} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {Html} from "@opendaw/lib-dom"

const className = Html.adoptStyleSheet(css, "ParameterLabel")

type Parameter<T extends number | boolean> = PluginEditorContext.Parameter<T>

const printOf = <T extends number | boolean>(parameter: Parameter<T>) =>
    parameter.stringMapping.x(parameter.valueMapping.y(parameter.getControlledUnitValue()))

type Construct = {
    lifecycle: Lifecycle
    parameter: Parameter<number> | Parameter<boolean>
    classList?: ReadonlyArray<string>
    framed?: boolean
}

export const ParameterLabel = (
    {lifecycle, parameter, classList, framed}: Construct): HTMLLabelElement => (
    <label className={Html.buildClassList(className, framed && "framed", ...classList ?? [])}
           onInit={element => {
               const onValueChange = () => {
                   const printValue = printOf<number | boolean>(parameter)
                   element.textContent = printValue.value
                   if (printValue.unit.length > 0) {
                       element.setAttribute("unit", printValue.unit)
                   } else {
                       element.removeAttribute("unit")
                   }
               }
               lifecycle.own(parameter.subscribe(onValueChange))
               onValueChange()
           }}/>
)