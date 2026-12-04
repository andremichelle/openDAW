import css from "./GateEditor.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {GateDisplay} from "./GateDisplay"

const className = Html.adoptStyleSheet(css, "GateEditor")

// Gate's controls area: envelope and bounds values, the sidechain, inverse and the level history
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, fields, project} = context
    const factory = DefaultFactory.of(context)
    const values = new Float32Array([Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY])
    lifecycle.own(project.floats(0, processorValues => values.set(processorValues)))
    const control = (parameter: PluginEditorContext.Parameter<number>) => (
        <div className="control">
            <h3>{parameter.name}</h3>
            {factory.parameterLabel(parameter, {align: "end"})}
        </div>
    )
    return (
        <div className={className}>
            <section className="envelope"/>
            <section className="bounds"/>
            {["attack", "hold", "release"].map(name => control(parameters.number(name)))}
            <div className="sidechain">{factory.sidechainButton(fields.pointer("sideChain"))}</div>
            {["threshold", "return", "floor"].map(name => control(parameters.number(name)))}
            <div className="inverse">{factory.toggle(parameters.boolean("inverse"))}</div>
            {GateDisplay(context, values)}
        </div>
    )
}
