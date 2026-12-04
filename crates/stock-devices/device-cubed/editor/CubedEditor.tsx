import css from "./CubedEditor.sass?inline"
import {DefaultObservableValue, int, ValueGuide} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {CubedActions} from "./CubedActions"
import {PatternControls} from "./PatternControls"
import {PatternGrid} from "./PatternGrid"
import {RandomizeDialog} from "./RandomizeDialog"

const className = Html.adoptStyleSheet(css, "CubedEditor")

export const RandomizeView = RandomizeDialog.view

// Cubed's controls area: the waveform and the knobs, the pattern controls and the step grid
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, ui} = context
    const factory = DefaultFactory.of(context)
    const knob = (path: string, guide?: ValueGuide.Options) => factory.knob(parameters.number(path), {guide, color: "black"})
    const waveform = parameters.number("waveform")
    const stepRange = lifecycle.own(new DefaultObservableValue<int>(16))
    const element: HTMLElement = (
        <div className={className}>
            <div className="controls">
                <div className="waveform">
                    {ui.parameter(factory.radioGroup(waveform, [
                        {value: 0, label: "Sawtooth", icon: "Sawtooth"},
                        {value: 1, label: "Square", icon: "Square"}
                    ], {framed: false, landscape: true, activeColor: "orange"}), waveform, {change: false})}
                </div>
                {knob("tuning", {snap: {threshold: 0.5}})}
                {knob("cutoff")}
                {knob("resonance")}
                {knob("envMod")}
                {knob("decay")}
                {knob("accent")}
                {knob("volume")}
            </div>
            <div className="body">
                <PatternControls context={context} stepRange={stepRange}/>
                <PatternGrid context={context} stepRange={stepRange}/>
            </div>
        </div>
    )
    ui.deviceMenu(() => [{label: "Pattern", separatorBefore: true, children: () => CubedActions.entries(context, element)}], {last: true})
    lifecycle.own(ui.contextMenu(element, () => CubedActions.entries(context, element)))
    return element
}
