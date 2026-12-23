import css from "./WummsEditor.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {WummsActions} from "./WummsActions"
import {WummsButtons} from "./WummsButtons"
import {WummsHelp} from "./WummsHelp"
import {WummsMachine} from "./WummsMachine"
import {WummsSurface} from "./WummsSurface"

const className = Html.adoptStyleSheet(css, "WummsEditor")
const Groups: ReadonlyArray<readonly [name: string, knobs: ReadonlyArray<string>]> = [
    ["", ["drive", "tone"]], ["PULSE", ["pulseColour", "pulseLevel"]], ["AMP", ["attack", "decay"]],
    ["RESONATOR", ["pitch", "bend", "time"]], ["", ["accent", "swing", "volume"]]
]

// the device: every knob in one row over the buttons and keys, the window shows the machine as a whole
export default (context: PluginEditorContext): HTMLElement => {
    const {parameters, ui, lifecycle} = context
    const factory = DefaultFactory.of(context)
    const machine = new WummsMachine(context)
    const display: HTMLElement = <div className="display"/>
    lifecycle.own(machine.display.catchupAndSubscribe(owner => {display.textContent = owner.getValue()}))
    ui.deviceMenu(() => [{
        label: "Beats", separatorBefore: true, children: () => WummsActions.entries(context)
    }], {last: true})
    return (
        <div className={className}>
            <div className="knobs">
                {Groups.map(([name, knobs]) => (
                    <div className="group">
                        <span>{name}</span>
                        <div>{knobs.map(path => factory.knob(parameters.number(path)))}</div>
                    </div>
                ))}
            </div>
            <div className="controls">
                <div className="side">
                    {display}
                    <div className="actions">
                        {factory.menuButton(<span>Beats</span>, () => WummsActions.entries(context), {color: "blue", tinyTriangle: true})}
                        {HelpDialog.button(context, "Wumms", WummsHelp)}
                        {factory.button("Open Machine", () => ui.window({title: "Wumms", icon: "DrumSet", width: 1040, height: 600},
                            windowed => WummsSurface.create(windowed)), {framed: true, color: "orange"})}
                    </div>
                </div>
                <div className="buttons">{WummsButtons.create(context, machine)}</div>
            </div>
            <div className="keys">{machine.keys.element}</div>
        </div>
    )
}
