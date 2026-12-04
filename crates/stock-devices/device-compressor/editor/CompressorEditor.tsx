import css from "./CompressorEditor.sass?inline"
import {createElement, Frag} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {CompressionCurve} from "./CompressionCurve"
import {Meters} from "./Meters"

const className = Html.adoptStyleSheet(css, "CompressorEditor")

// Compressor's controls area: the switches and sidechain, eight values, the transfer curve and the meters
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, fields, project} = context
    const factory = DefaultFactory.of(context)
    const values = new Float32Array([Number.NEGATIVE_INFINITY, 0.0, Number.NEGATIVE_INFINITY])
    lifecycle.own(project.floats(0, processorValues => values.set(processorValues)))
    const control = (parameter: PluginEditorContext.Parameter<number>) => (
        <Frag>
            <span>{parameter.name}</span>
            {factory.parameterLabel(parameter, {align: "end"})}
        </Frag>
    )
    return (
        <div className={className}>
            <div className="toggle-buttons">
                {["automakeup", "autoattack", "autorelease", "lookahead"].map(name => factory.toggle(parameters.boolean(name)))}
                {factory.sidechainButton(fields.pointer("sideChain"))}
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
