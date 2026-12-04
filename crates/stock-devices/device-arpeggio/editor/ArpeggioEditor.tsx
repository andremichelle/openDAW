import css from "./ArpeggioEditor.sass?inline"
import {clamp, DefaultObservableValue, int} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {ArpeggioLanes} from "./ArpeggioLanes"
import {StepGrid} from "./StepGrid"

const className = Html.adoptStyleSheet(css, "ArpeggioEditor")
const MaxSeed = 999999

// Arpeggio's controls area: the walk, time and note controls, the step sequencer with its toolbar
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, fields} = context
    const factory = DefaultFactory.of(context)
    const stepRange = lifecycle.own(new DefaultObservableValue<int>(16))
    const lane = lifecycle.own(new DefaultObservableValue<int>(0))
    const namesOf = (parameter: PluginEditorContext.Parameter<number>, count: int): ReadonlyArray<string> =>
        Array.from({length: count}, (_, index) => parameter.stringMapping.x(index).value)
    const control = (area: string, parameter: PluginEditorContext.Parameter<number> | PluginEditorContext.Parameter<boolean>,
                     menu?: ReadonlyArray<string>) => (
        <div className={Html.buildClassList("control", area)}>
            <h3>{parameter.name}</h3>
            {factory.parameterLabel(parameter, {menu})}
        </div>
    )
    const menuControl = (area: string, path: string, count: int) => {
        const parameter = parameters.number(path)
        return control(area, parameter, namesOf(parameter, count))
    }
    const section = (name: string, edge: string) => [
        <section className={edge}/>,
        <h3 className={Html.buildClassList("rotated", edge)}>{name}</h3>
    ]
    const toolbar: HTMLElement = (
        <div className="toolbar">
            <div className="field">
                <label>Length</label>
                {factory.numberInput(fields.number("patternLength"), {maxChars: 2, min: 1, max: ArpeggioLanes.StepCount})}
            </div>
            <div className="field steps">
                <label>Steps</label>
                {factory.radioGroup(stepRange, [16, 32, 48, 64].map(value => ({value, label: String(value)})), {framed: false})}
            </div>
            <div className="field">
                <div className="group">
                    {factory.button("<", () => context.edit(() => ArpeggioLanes.rotate(context, 1)), {color: "blue"})}
                    {factory.button(">", () => context.edit(() => ArpeggioLanes.rotate(context, -1)), {color: "blue"})}
                </div>
                {factory.button("Clear", () => context.edit(() => ArpeggioLanes.clear(context)), {color: "green"})}
            </div>
            <div className="field">
                <label>Seed</label>
                {factory.numberInput(fields.number("seed"), {maxChars: 6, min: 0, max: MaxSeed})}
                {factory.button({icon: "Random"}, () => context.edit(() =>
                    fields.number("seed").setValue(Math.floor(Math.random() * MaxSeed))), {color: "orange", tooltip: "Reseed"})}
            </div>
            <div className="field">
                <label>Chords</label>
                {factory.checkbox(parameters.boolean("followChords"), {icon: "Checkbox"},
                    {framed: false, pointer: false, activeColor: "orange", tooltip: "Follow the chord track"})}
            </div>
        </div>
    )
    return (
        <div className={className}>
            <div className="labels">
                {section("WALK", "first")}
                {section("TIME", "middle")}
                {section("NOTE", "last")}
                {menuControl("mode", "modeIndex", 18)}
                {menuControl("order", "order", 2)}
                {control("octaves", parameters.number("numOctaves"))}
                {control("hold", parameters.boolean("hold"))}
                {control("rate", parameters.number("rateIndex"))}
                {control("repeat", parameters.number("repeat"))}
                {menuControl("retrigger", "retrigger", 4)}
                {control("offset", parameters.number("offset"))}
                {control("gate", parameters.number("gate"))}
                {control("velocity", parameters.number("velocity"))}
            </div>
            <div className="sequencer">
                {toolbar}
                <StepGrid context={context} stepRange={stepRange} lane={lane}/>
            </div>
        </div>
    )
}
