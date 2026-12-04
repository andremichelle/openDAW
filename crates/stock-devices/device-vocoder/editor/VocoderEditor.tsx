import css from "./VocoderEditor.sass?inline"
import {DefaultObservableValue, Terminator} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {AudioAnalyser} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {DisplayMode, VocoderTransform} from "./VocoderTransform"
import {ModulatorSourceMenu} from "./ModulatorSourceMenu"

const className = Html.adoptStyleSheet(css, "VocoderEditor")

const MODULATOR_SPECTRUM = 0xFFE
const CARRIER_SPECTRUM = 0xFFF

// Vocoder's controls area: the band display, the modulator, bands and display choice, and ten knobs
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, fields, project} = context
    const factory = DefaultFactory.of(context)
    const displayMode = lifecycle.own(new DefaultObservableValue<number>(DisplayMode.Transform))
    const spectrum = new Float32Array(AudioAnalyser.DEFAULT_SIZE)
    const spectrumSubscription = lifecycle.own(new Terminator())
    lifecycle.own(displayMode.catchupAndSubscribe(() => {
        spectrumSubscription.terminate()
        spectrum.fill(0)
        const mode = displayMode.getValue()
        if (mode === DisplayMode.Modulator) {
            spectrumSubscription.own(project.floats(MODULATOR_SPECTRUM, values => spectrum.set(values)))
        } else if (mode === DisplayMode.Carrier) {
            spectrumSubscription.own(project.floats(CARRIER_SPECTRUM, values => spectrum.set(values)))
        }
    }))
    return (
        <div className={className}>
            <div className="display">{VocoderTransform(context, displayMode, spectrum)}</div>
            <div className="controls">
                {ModulatorSourceMenu(context)}
                <div className="selector">
                    <h1>Bands</h1>
                    {factory.radioGroup(fields.number("bandCount"), [8, 12, 16].map(value => ({value, label: String(value)})))}
                </div>
                <div className="selector">
                    <h1>Display</h1>
                    {factory.radioGroup(displayMode, [
                        {value: DisplayMode.Transform, label: "T", tooltip: "Transform"},
                        {value: DisplayMode.Modulator, label: "M", tooltip: "Modulator Spectrum"},
                        {value: DisplayMode.Carrier, label: "C", tooltip: "Carrier Spectrum"}
                    ])}
                </div>
            </div>
            {["carrierMinFreq", "carrierMaxFreq", "modulatorMinFreq", "modulatorMaxFreq", "qStart", "qEnd",
                "envAttack", "envRelease", "gain", "mix"].map(name => factory.knob(parameters.number(name)))}
        </div>
    )
}
