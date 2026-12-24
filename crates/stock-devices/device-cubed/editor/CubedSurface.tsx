import css from "./CubedSurface.sass?inline"
import {clamp, DefaultObservableValue, int} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {PianoRollButton} from "../../step-machine/editor/PianoRollButton"
import {CubedActions} from "./CubedActions"
import {CubedHelp} from "./CubedHelp"
import {CubedKnobs} from "./CubedKnobs"
import {CubedPatterns} from "./CubedPatterns"
import {NoteRaster} from "./NoteRaster"
import {PatternControls} from "./PatternControls"

const className = Html.adoptStyleSheet(css, "CubedSurface")

/** the whole machine in a window: large knobs and the notes of the pattern in a raster */
export namespace CubedSurface {
    export const create = (context: PluginEditorContext): HTMLElement => {
        const {lifecycle} = context
        const factory = DefaultFactory.of(context)
        const stepRange = lifecycle.own(new DefaultObservableValue<int>(16))
        const steps = CubedPatterns.read(context).steps
        const start = steps.find(({active}) => active) ?? steps[0]
        const lowest = lifecycle.own(new DefaultObservableValue<int>(Math.min(Math.floor(start.note / 12) * 12, 108)))
        const shift = (octaves: int) => lowest.setValue(clamp(lowest.getValue() + octaves * 12, 0, 108))
        return (
            <div className={className} data-multi-touch>
                <div className="top">{CubedKnobs.create(context)}</div>
                <div className="bar">
                    <PatternControls context={context} stepRange={stepRange}/>
                    {PianoRollButton.create(context, () => CubedActions.pattern(context))}
                    {HelpDialog.button(context, "Cubed", CubedHelp)}
                    <div className="octave">
                        <span>Octave</span>
                        {factory.button("▼", () => shift(-1), {framed: true, color: "orange"})}
                        {factory.button("▲", () => shift(1), {framed: true, color: "orange"})}
                    </div>
                </div>
                <NoteRaster context={context} stepRange={stepRange} lowest={lowest}/>
            </div>
        )
    }
}
