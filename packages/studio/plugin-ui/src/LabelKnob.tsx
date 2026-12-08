import css from "./LabelKnob.sass?inline"
import {Lifecycle, unitValue} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {Knob} from "./Knob"
import {ParameterLabel} from "./ParameterLabel"

const className = Html.adoptStyleSheet(css, "LabelKnob")

type Construct = {
    lifecycle: Lifecycle
    parameter: PluginEditorContext.Parameter<number>
    anchor: unitValue
}

export const LabelKnob = ({lifecycle, parameter, anchor}: Construct) => {
    return (
        <div className={className}>
            <Knob lifecycle={lifecycle} value={parameter} anchor={anchor}/>
            <ParameterLabel lifecycle={lifecycle}
                            parameter={parameter}/>
        </div>
    )
}
