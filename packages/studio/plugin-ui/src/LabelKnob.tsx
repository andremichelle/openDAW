import {Lifecycle, unitValue} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {Knob} from "./Knob"
import {ParameterLabel} from "./ParameterLabel"

type Construct = {
    lifecycle: Lifecycle
    parameter: PluginEditorContext.Parameter<number>
    anchor: unitValue
}

export const LabelKnob = ({lifecycle, parameter, anchor}: Construct) => {
    return (
        <div style={{display: "contents"}}>
            <Knob lifecycle={lifecycle} value={parameter} anchor={anchor}/>
            <ParameterLabel lifecycle={lifecycle}
                            parameter={parameter}/>
        </div>
    )
}
