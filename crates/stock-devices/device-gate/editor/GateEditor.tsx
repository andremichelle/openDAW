import css from "./GateEditor.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {AutomatableParameterFieldAdapter, PluginEditorContext} from "@opendaw/studio-adapters"
import {GateDisplay} from "./GateDisplay"

const className = Html.adoptStyleSheet(css, "GateEditor")

// Gate's controls area: envelope and bounds values, the sidechain, inverse and the level history
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, fields, ui, project} = context
    const values = new Float32Array([Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY])
    lifecycle.own(project.floats(0, processorValues => values.set(processorValues)))
    const control = (parameter: AutomatableParameterFieldAdapter<number>) => (
        <div className="control">
            <h3>{parameter.name}</h3>
            {ui.parameterLabel(parameter, {align: "end"})}
        </div>
    )
    return (
        <div className={className}>
            <section className="envelope"/>
            <section className="bounds"/>
            {["attack", "hold", "release"].map(name => control(parameters.number(name)))}
            <div className="sidechain">{ui.sidechainButton(fields.pointer("sideChain"))}</div>
            {["threshold", "return", "floor"].map(name => control(parameters.number(name)))}
            <div className="inverse">{ui.toggle(parameters.boolean("inverse"))}</div>
            {GateDisplay(context, values)}
        </div>
    )
}
