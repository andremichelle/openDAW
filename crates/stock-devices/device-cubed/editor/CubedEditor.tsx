import css from "./CubedEditor.sass?inline"
import {DefaultObservableValue, int, Terminator} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {KeyChoice} from "../../step-machine/editor/KeyChoice"
import {PianoRollButton} from "../../step-machine/editor/PianoRollButton"
import {CubedActions} from "./CubedActions"
import {CubedHelp} from "./CubedHelp"
import {CubedKnobs} from "./CubedKnobs"
import {CubedLane} from "./CubedLanes"
import {CubedSteps} from "./CubedSteps"
import {CubedSurface} from "./CubedSurface"
import {PatternControls} from "./PatternControls"
import {RandomizeDialog} from "./RandomizeDialog"

const className = Html.adoptStyleSheet(css, "CubedEditor")
const Lanes: ReadonlyArray<CubedLane> = ["active", "accent", "slide"]

export const RandomizeView = RandomizeDialog.view

// the device: the knobs and one row of step keys, a tap sets what the lane choice names; the window shows the notes
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, ui} = context
    const factory = DefaultFactory.of(context)
    const stepRange = lifecycle.own(new DefaultObservableValue<int>(16))
    const laneIndex = lifecycle.own(new DefaultObservableValue<int>(0))
    const lane = lifecycle.own(new DefaultObservableValue<CubedLane>("active"))
    lifecycle.own(laneIndex.subscribe(owner => lane.setValue(Lanes[owner.getValue()])))
    const element: HTMLElement = (
        <div className={className}>
            <div className="top">{CubedKnobs.create(context)}</div>
            <div className="bar">
                <PatternControls context={context} stepRange={stepRange}/>
            </div>
            <div className="bar">
                {KeyChoice.ofValue(lifecycle.own(new Terminator()), laneIndex, ["Notes", "Accent", "Slide"])}
                {PianoRollButton.create(context, () => CubedActions.pattern(context))}
                {HelpDialog.button(context, "Cubed", CubedHelp)}
                {factory.button("Open Machine", () => ui.window({title: "Cubed", icon: "Cube", width: 1040, height: 620},
                    windowed => CubedSurface.create(windowed)), {framed: true, color: "orange"})}
            </div>
            {CubedSteps.strip(context, stepRange, lane).element}
        </div>
    )
    ui.deviceMenu(() => [{label: "Pattern", separatorBefore: true, children: () => CubedActions.entries(context, element)}], {last: true})
    lifecycle.own(ui.contextMenu(element, () => CubedActions.entries(context, element)))
    return element
}
