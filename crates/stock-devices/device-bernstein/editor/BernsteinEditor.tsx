import css from "./BernsteinEditor.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {SoundChooser} from "../../synth-parts/editor/SoundChooser"
import {BernsteinDisplays} from "./BernsteinDisplays"
import {BernsteinHelp} from "./BernsteinHelp"
import {BernsteinLabels} from "./BernsteinLabels"
import {BernsteinPlayer} from "./BernsteinPlayer"
import {BernsteinSurface} from "./BernsteinSurface"

const className = Html.adoptStyleSheet(css, "BernsteinEditor")

// the device: the sound and its most wanted knobs, the window shows everything
export default (context: PluginEditorContext): HTMLElement => {
    const {parameters, ui} = context
    const factory = DefaultFactory.of(context)
    ui.deviceMenu(() => [{label: "Klänge", separatorBefore: true, children: () => BernsteinPlayer.menu(context)}], {last: true})
    return (
        <div className={className} data-multi-touch>
            <div className="side">
                {SoundChooser(context, BernsteinPlayer)}
                <div className="screen">{BernsteinDisplays.filter(context)}</div>
                <div className="actions">
                    {HelpDialog.button(context, "Bernstein", BernsteinHelp)}
                    {factory.button("Groß öffnen", () => ui.window({title: "Bernstein", icon: "Piano", width: 1040, height: 690},
                        windowed => BernsteinSurface.create(windowed)), {framed: true, color: "orange"})}
                </div>
            </div>
            <div className="knobs">
                {BernsteinLabels.Strip.map(path => factory.knob(parameters.number(path), {label: BernsteinLabels.Knobs[path][0]}))}
            </div>
        </div>
    )
}
