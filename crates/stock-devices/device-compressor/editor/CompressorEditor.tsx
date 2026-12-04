import css from "./CompressorEditor.sass?inline"
import {createElement, Frag} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {AutomatableParameterFieldAdapter, PluginEditorContext} from "@opendaw/studio-adapters"
import {CompressionCurve} from "./CompressionCurve"
import {Meters} from "./Meters"

const className = Html.adoptStyleSheet(css, "CompressorEditor")

// Compressor's controls area: the switches and sidechain, eight values, the transfer curve and the meters
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, fields, ui, project} = context
    const values = new Float32Array([Number.NEGATIVE_INFINITY, 0.0, Number.NEGATIVE_INFINITY])
    lifecycle.own(project.floats(0, processorValues => values.set(processorValues)))
    const control = (parameter: AutomatableParameterFieldAdapter<number>) => (
        <Frag>
            <span>{parameter.name}</span>
            {ui.parameterLabel(parameter, {align: "end"})}
        </Frag>
    )
    return (
        <div className={className}>
            <div className="toggle-buttons">
                {["automakeup", "autoattack", "autorelease", "lookahead"].map(name => ui.toggle(parameters.boolean(name)))}
                {ui.sidechainButton(fields.pointer("sideChain"))}
            </div>
            <div className="control-section">
                <div className="controls">
                    {["threshold", "ratio", "knee", "makeup"].map(name => control(parameters.number(name)))}
                </div>
                <div className="controls">
                    {["attack", "release", "inputgain", "mix"].map(name => control(parameters.number(name)))}
                </div>
            </div>
            {CompressionCurve(context, values)}
            {Meters(context, values)}
        </div>
    )
}
