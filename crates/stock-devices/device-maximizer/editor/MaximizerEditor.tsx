import css from "./MaximizerEditor.sass?inline"
import {Arrays} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {Meters} from "./Meters"

const className = Html.adoptStyleSheet(css, "MaximizerEditor")

// a marker per decibel from +3 down to -24, a long one every 3 dB
const Markers = Arrays.create(index => ({long: (3 - index) % 3 === 0, decibel: 3 - index}), 28)

// Maximizer's controls area: input, reduction and output meters, lookahead and the threshold slider
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, fields, theme, project, edit} = context
    const factory = DefaultFactory.of(context)
    const lookahead = fields.boolean("lookahead")
    // the peak broadcasts: [peakL, peakR, rmsL, rmsR]
    const inputPeaks = new Float32Array(4)
    const outputPeaks = new Float32Array(4)
    const reduction = new Float32Array(1)
    lifecycle.ownAll(
        project.floats(1, values => inputPeaks.set(values)),
        project.floats(undefined, values => outputPeaks.set(values)),
        project.floats(0, values => reduction.set(values))
    )
    const lookaheadButton: HTMLElement = <div className="lookahead">Lookahead</div>
    lifecycle.ownAll(
        lookahead.catchupAndSubscribe(field => lookaheadButton.classList.toggle("active", field.getValue())),
        Events.subscribe(lookaheadButton, "click", () => edit(() => lookahead.setValue(!lookahead.getValue())))
    )
    return (
        <div className={className}>
            <Meters lifecycle={lifecycle} theme={theme} inputPeaks={inputPeaks} outputPeaks={outputPeaks} reduction={reduction}/>
            {lookaheadButton}
            <div className="slider-section">{factory.volumeSlider(parameters.number("threshold"), {markers: Markers})}</div>
        </div>
    )
}
