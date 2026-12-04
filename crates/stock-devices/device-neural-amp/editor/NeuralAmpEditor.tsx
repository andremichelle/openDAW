import css from "./NeuralAmpEditor.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {Spectrum} from "./Spectrum"

const className = Html.adoptStyleSheet(css, "NeuralAmpEditor")

// NeuralAmp's controls area: the output spectrum, the studio's model browser, the gains, mix and mono
export default (context: PluginEditorContext): HTMLElement => {
    const {parameters, fields, ui} = context
    return (
        <div className={className}>
            {Spectrum.create(context)}
            {ui.neuralAmpModel(fields.pointer("model"))}
            <div className="controls-row">
                {ui.knob(parameters.number("inputGain"), {anchor: 0.5})}
                {ui.knob(parameters.number("mix"), {anchor: 1.0})}
                {ui.knob(parameters.number("outputGain"), {anchor: 0.5})}
                {ui.checkbox(fields.boolean("mono"), {icon: "Checkbox", label: "Mono"}, {framed: false})}
            </div>
        </div>
    )
}
