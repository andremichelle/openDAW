import css from "./CorrodeEditor.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {Corrode} from "./Corrode"
import {CorrodeDisplay} from "./CorrodeDisplay"

const className = Html.adoptStyleSheet(css, "CorrodeEditor")

const ModeTooltips: ReadonlyArray<string> = [
    "One band-passed noise modulates both channels",
    "Independent band-passed noise per channel",
    "A sine at Freq modulates both channels"
]

// Corrode's controls area: the band display, the mode and the frequency, width and amount
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters} = context
    const factory = DefaultFactory.of(context)
    const mode = parameters.number("mode")
    const control = (parameter: PluginEditorContext.Parameter<number>): HTMLElement => (
        <div className="control">
            <h3>{parameter.name}</h3>
            {factory.parameterLabel(parameter)}
        </div>
    )
    const widthControl = control(parameters.number("width"))
    lifecycle.own(mode.catchupAndSubscribe(owner =>
        widthControl.classList.toggle("disabled", owner.getControlledValue() === Corrode.SineMode)))
    const modes = factory.radioGroup(mode, Corrode.Modes.map((name, index) => ({value: index, label: name, tooltip: ModeTooltips[index]})),
        {color: "shadow", activeColor: "orange"})
    modes.classList.add("modes")
    return (
        <div className={className}>
            <div className="display">{CorrodeDisplay(context)}</div>
            {modes}
            {control(parameters.number("frequency"))}
            {widthControl}
            {control(parameters.number("amount"))}
        </div>
    )
}
