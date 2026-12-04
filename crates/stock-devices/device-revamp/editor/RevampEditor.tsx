import css from "./RevampEditor.sass?inline"
import {asDefined} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {LowBandAnalyser} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {createCurveRenderer, plotSpectrum} from "./Renderer"
import {createDisplay} from "./Display"
import {ColorSets, decibelValueGuide, orderValueGuide, symbols, xAxis, yAxis} from "./constants"
import {LinearScale} from "./Scales"

const className = Html.adoptStyleSheet(css, "RevampEditor")

const SPECTRUM = 0xFFF
const SPECTRUM_LOW = 0xFFE
const bands = ["highPass", "lowShelf", "lowBell", "midBell", "highBell", "highShelf", "lowPass"] as const

// Revamp's controls area: the curves over the live spectrum, a switch per band and the bands' values
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, theme, project} = context
    const factory = DefaultFactory.of(context)
    const spectrum: HTMLCanvasElement = <canvas/>
    const spectrumContext = asDefined(spectrum.getContext("2d"))
    const spectrumScale = new LinearScale(-60.0, -3.0)
    const spectrumLow = new Float32Array(LowBandAnalyser.NUM_BINS)
    const grid: SVGSVGElement = <svg/>
    lifecycle.ownAll(
        project.floats(SPECTRUM_LOW, values => spectrumLow.set(values)),
        project.floats(SPECTRUM, values =>
            plotSpectrum(spectrumContext, xAxis, spectrumScale, theme, values, project.sampleRate, spectrumLow)),
        createDisplay(xAxis, yAxis, grid))
    const curves = createCurveRenderer(context, xAxis, yAxis)
    const column = (band: string, names: ReadonlyArray<string>): HTMLElement => (
        <div className="column">
            {names.map(name => factory.parameterLabel(parameters.number(`${band}.${name}`), {
                align: "end", flyout: true, guide: name === "order" ? orderValueGuide : name === "gain" ? decibelValueGuide : undefined
            }))}
        </div>
    )
    return (
        <div className={className}>
            <div className="default-screen">
                {grid}
                {spectrum}
                {curves}
                <div className="switches">
                    {bands.map((band, index) => {
                        const toggle = factory.checkbox(parameters.boolean(`${band}.enabled`), {icon: symbols[index]},
                            {framed: false, pointer: false})
                        toggle.style.setProperty("--band-color", ColorSets[index].full.toString())
                        return toggle
                    })}
                </div>
            </div>
            {column("highPass", ["frequency", "order", "q"])}
            {column("lowShelf", ["frequency", "gain"])}
            {column("lowBell", ["frequency", "gain", "q"])}
            {column("midBell", ["frequency", "gain", "q"])}
            {column("highBell", ["frequency", "gain", "q"])}
            {column("highShelf", ["frequency", "gain"])}
            {column("lowPass", ["frequency", "order", "q"])}
        </div>
    )
}
