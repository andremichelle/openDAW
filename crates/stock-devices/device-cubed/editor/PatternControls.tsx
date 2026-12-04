import css from "./PatternControls.sass?inline"
import {clamp, DefaultObservableValue, int} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {CubedPatternData} from "./CubedPatternData"
import {CubedPatterns} from "./CubedPatterns"
import {CubedRandomize, CubedRandomizeOptions} from "./CubedRandomize"
import {RandomizeDialog} from "./RandomizeDialog"

const className = Html.adoptStyleSheet(css, "CubedPatternControls")

type Construct = {
    context: PluginEditorContext
    stepRange: DefaultObservableValue<int>
}

// the pattern, randomize, groove, rotate, clear, length and the shown range of steps
export const PatternControls = ({context, stepRange}: Construct) => {
    const {lifecycle, parameters, fields, ui, project} = context
    const factory = DefaultFactory.of(context)
    const patternIndex = parameters.number("patternIndex")
    const randomizeOptions = lifecycle.own(new DefaultObservableValue<CubedRandomizeOptions>(CubedRandomize.Default))
    const followKey = lifecycle.own(new DefaultObservableValue<boolean>(true))
    const projectKey = () => project.keyAt(project.position.getValue())
    const currentOptions = (): CubedRandomizeOptions => followKey.getValue()
        ? RandomizeDialog.applyKey(randomizeOptions.getValue(), projectKey()) : randomizeOptions.getValue()
    const randomize = (options: CubedRandomizeOptions) => context.edit(() => CubedPatterns.randomize(context, options))
    const onRandomClick = (event: MouseEvent) => {
        if (event.shiftKey) {
            ui.dialog({headline: "Randomizer", icon: "Random"}, RandomizeDialog.view,
                RandomizeDialog.encode(currentOptions(), followKey.getValue()), value => RandomizeDialog.output(value).ifSome(output => {
                    if (output.kind === "follow") {return followKey.setValue(output.value)}
                    randomizeOptions.setValue(output.options)
                    if (output.kind === "randomize") {randomize(output.options)}
                }))
        } else {
            randomize(currentOptions())
        }
    }
    const groove = factory.grooveButton(() => fields.pointer("groove"), "Groove", {framed: true, color: "purple"})
    groove.classList.add("groove")
    return (
        <div className={className}>
            <div className="field">
                <label>Pattern</label>
                {ui.parameter(factory.numberInput(patternIndex, {
                    strings: patternIndex.stringMapping, guard: value => clamp(value, 0, CubedPatterns.Count - 1)
                }), patternIndex, {change: false, offset: 2})}
            </div>
            <div className="field">
                {factory.button({icon: "Random"}, onRandomClick, {color: "orange", tooltip: "Random (Shift for options)"})}
                {groove}
                <div className="group">
                    {factory.button("<", () => context.edit(() => CubedPatterns.rotate(context, 1)), {color: "blue"})}
                    {factory.button(">", () => context.edit(() => CubedPatterns.rotate(context, -1)), {color: "blue"})}
                </div>
                {factory.button("Clear", () => context.edit(() => CubedPatterns.clear(context)), {color: "green"})}
            </div>
            <div className="field">
                <label>Length</label>
                <div className="length">
                    {factory.numberInput(CubedPatterns.lengthModel(context), {guard: value => clamp(value, 1, CubedPatternData.MaxSteps)})}
                </div>
            </div>
            <div className="field steps">
                <label>Steps</label>
                {factory.radioGroup(stepRange, [16, 32, 48, 64].map(value => ({value, label: String(value)})), {framed: false})}
            </div>
        </div>
    )
}
