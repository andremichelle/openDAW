import css from "./StereoToolEditor.sass?inline"
import {ValueGuide, ValueMapping} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {Mixing} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {AutoGainButton} from "./AutoGainButton"

const className = Html.adoptStyleSheet(css, "StereoToolEditor")

const CommonDecibel: ValueGuide.Options = {snap: {threshold: [-12, -9, -6, -3].map(db => ValueMapping.DefaultDecibel.x(db)), snapLength: 12}}
const Center: ValueGuide.Options = {snap: {threshold: 0.5, snapLength: 12}}
const PanningLaws: ReadonlyArray<readonly [string, Mixing]> = [["Linear", Mixing.Linear], ["Equal Power", Mixing.EqualPower]]

// Stereo Tool's controls area: volume with auto gain, panning, stereo width and the invert and swap switches
export default (context: PluginEditorContext): HTMLElement => {
    const {parameters, fields, ui, edit} = context
    const factory = DefaultFactory.of(context)
    const panningMixing = fields.number("panningMixing")
    ui.deviceMenu(() => [{
        label: "Panning", children: () => PanningLaws.map(([label, value]) => ({
            label, checked: panningMixing.getValue() === value, action: () => edit(() => panningMixing.setValue(value))
        }))
    }])
    const switches: ReadonlyArray<readonly [string, string, "red" | "blue", string]> = [
        ["L-", "invertL", "red", "Invert"], ["R-", "invertR", "red", "Invert"], ["LR", "swap", "blue", "Swap"]
    ]
    return (
        <div className={className}>
            {factory.knob(parameters.number("volume"), {guide: CommonDecibel})}
            {AutoGainButton(context)}
            {factory.knob(parameters.number("panning"), {guide: Center, anchor: 0.5})}
            {factory.knob(parameters.number("stereo"), {guide: Center, anchor: 0.5})}
            <div className="checkboxes">
                {switches.map(([label, name, color, icon]) => factory.checkbox(parameters.boolean(name), {icon},
                    {framed: false, color: "cream", activeColor: color, title: label, rows: [0.625]}))}
            </div>
        </div>
    )
}
