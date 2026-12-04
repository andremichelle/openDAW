import css from "./NeuralAmpEditor.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {Spectrum} from "./Spectrum"

const className = Html.adoptStyleSheet(css, "NeuralAmpEditor")

// NeuralAmp's controls area: the output spectrum, the studio's model browser, the gains, mix and mono
export default (context: PluginEditorContext): HTMLElement => {
    const {parameters, fields, ui} = context
    const factory = DefaultFactory.of(context)
    return (
        <div className={className}>
            {Spectrum.create(context)}
            {ui.neuralAmpModel(fields.pointer("model"))}
            <div className="controls-row">
                {factory.knob(parameters.number("inputGain"), {anchor: 0.5})}
                {factory.knob(parameters.number("mix"), {anchor: 1.0})}
                {factory.knob(parameters.number("outputGain"), {anchor: 0.5})}
                {factory.checkbox(fields.boolean("mono"), {icon: "Checkbox", label: "Mono"}, {framed: false})}
            </div>
        </div>
    )
}
