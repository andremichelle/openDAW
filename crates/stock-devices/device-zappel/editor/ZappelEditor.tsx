import css from "./ZappelEditor.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {PianoRollButton} from "../../step-machine/editor/PianoRollButton"
import {ZappelDials} from "./ZappelDials"
import {ZappelGrooves} from "./ZappelGrooves"
import {ZappelHelp} from "./ZappelHelp"
import {ZappelMachine} from "./ZappelMachine"
import {ZappelPads} from "./ZappelPads"
import {ZappelPattern} from "./ZappelPattern"
import {ZappelRoll} from "./ZappelRoll"
import {ZappelStage} from "./ZappelStage"
import {ZappelSurface} from "./ZappelSurface"

const className = Html.adoptStyleSheet(css, "ZappelEditor")

// the device: the band, the steps of the chosen track and its dials, the window shows everything
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, ui} = context
    const factory = DefaultFactory.of(context)
    const machine = new ZappelMachine(context)
    const idea: HTMLElement = <div className="idea"/>
    lifecycle.own(parameters.number("patternIndex").catchupAndSubscribe(() => {idea.textContent = `Idee ${ZappelPattern.current(context) + 1}`}))
    ui.deviceMenu(() => [{label: "Beats", separatorBefore: true, children: () => ZappelGrooves.menu(context)}], {last: true})
    return (
        <div className={className} data-multi-touch>
            <div className="band">
                {ZappelStage(context, machine)}
                {ZappelPads.steps(context, machine)}
            </div>
            {ZappelDials(context, machine)}
            <div className="actions">
                {idea}
                {factory.menuButton(<span>Beats</span>, () => ZappelGrooves.menu(context), {color: "blue", tinyTriangle: true})}
                {PianoRollButton.create(context, () => ZappelRoll.pattern(context))}
                {HelpDialog.button(context, "Zappel", ZappelHelp)}
                {factory.button("Groß öffnen", () => ui.window({title: "Zappel", icon: "DrumSet", width: 1060, height: 620},
                    windowed => ZappelSurface.create(windowed)), {framed: true, color: "orange"})}
            </div>
        </div>
    )
}
