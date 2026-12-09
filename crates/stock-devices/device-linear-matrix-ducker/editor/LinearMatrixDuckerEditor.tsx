import css from "./LinearMatrixDuckerEditor.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {DuckerDisplay} from "./DuckerDisplay"

const className = Html.adoptStyleSheet(css, "LinearMatrixDuckerEditor")

export default (context: PluginEditorContext): HTMLElement => {
    const {parameters, fields} = context
    const factory = DefaultFactory.of(context)
    const time = (name: string): HTMLElement => {
        const parameter = parameters.number(name)
        return (
            <div className="time">
                <h3>{parameter.name}</h3>
                {factory.parameterLabel(parameter, {flyout: false})}
            </div>
        )
    }
    return (
        <div className={className}>
            <div className="screen">
                {DuckerDisplay(context)}
                <div className="times">{["attack", "hold", "release"].map(time)}</div>
                {factory.radioGroup(parameters.number("mode"), [
                    {value: 0, label: "PEAK", tooltip: "Follows every sample peak"},
                    {value: 1, label: "ISP", tooltip: "Catches peaks between samples (4x oversampled)"},
                    {value: 2, label: "RMS", tooltip: "Follows the average level for a smoother response"}
                ], {framed: false, className: "mode"})}
            </div>
            <div className="knobs">
                {factory.knob(parameters.number("range"), {anchor: 0.5})}
                {factory.knob(parameters.number("stereo"))}
                {factory.knob(parameters.number("mix"))}
                <div className="sidechain">{factory.sidechainButton(fields.pointer("sideChain"))}</div>
            </div>
        </div>
    )
}
