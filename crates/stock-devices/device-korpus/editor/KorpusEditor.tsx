import css from "./KorpusEditor.sass?inline"
import {Arrays, int, ValueGuide} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {KorpusLabels} from "./KorpusLabels"

const className = Html.adoptStyleSheet(css, "KorpusEditor")

export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, ui, edit} = context
    const factory = DefaultFactory.of(context)
    const parameter = (path: string) => parameters.number(path)
    const [exciter, objectA, objectB, routing] = ["exciter", "objectA", "objectB", "routing"].map(parameter)
    const knob = (path: string, label?: string, guide?: ValueGuide.Options) =>
        factory.knob(parameter(path), {label, color: "black", guide, anchor: 0.0})
    const optionLabels = (owner: PluginEditorContext.Parameter<number>, count: int) =>
        Arrays.create(index => owner.stringMapping.x(index).value, count)
    const sizerLabels = [...optionLabels(exciter, 5), ...optionLabels(objectA, 6), ...optionLabels(objectB, 7),
        ...optionLabels(routing, 2), ...KorpusLabels.Strings, ...KorpusLabels.Pipes]
    const labelOf = (owner: PluginEditorContext.Parameter<number>, index: int): string => {
        const material = owner.stringMapping.x(index).value
        return owner === objectA ? KorpusLabels.objectA(exciter.getValue(), index, material) : material
    }
    const dropdown = (owner: PluginEditorContext.Parameter<number>, count: int) => {
        const label: HTMLElement = <span/>
        const update = () => label.textContent = labelOf(owner, owner.getValue())
        lifecycle.own(owner.catchupAndSubscribe(update))
        if (owner === objectA) {lifecycle.own(exciter.subscribe(update))}
        const value: HTMLElement = (
            <div className="value">
                {sizerLabels.map(text => <span className="sizer">{text}</span>)}
                {label}
            </div>
        )
        return ui.parameter(factory.menuButton(value, () => Arrays.create(index => ({
            label: labelOf(owner, index), checked: index === owner.getValue(),
            action: () => edit(() => owner.setValue(index))
        }), count), {colored: false, pointer: true}), owner, {change: false})
    }
    const tuneB = parameter("tuneB")
    const semitoneDetents: ValueGuide.Options = {trackLength: 384,
        snap: {snapLength: 8, threshold: Arrays.create(index => tuneB.valueMapping.x(index - 24), 49)}}
    const objectBKnobs: HTMLElement = (
        <div className="knobs">
            <div className="row">{knob("dampingB", "Damping")}{knob("tuneB", "Tune", semitoneDetents)}</div>
            <div className="row">{knob("widthB", "Width")}{knob("levelB", "Level")}</div>
        </div>
    )
    const routingDropdown = dropdown(routing, 2)
    const coupleKnob = knob("couple")
    const strokeKnob = knob("stroke")
    lifecycle.own(exciter.catchupAndSubscribe(owner => {
        const value = owner.getValue()
        strokeKnob.classList.toggle("inactive", value === 1 || value === 4)
    }))
    lifecycle.own(objectB.catchupAndSubscribe(owner => {
        const bypassed = owner.getValue() === 6
        objectBKnobs.classList.toggle("inactive", bypassed)
        routingDropdown.classList.toggle("inactive", bypassed)
        coupleKnob.classList.toggle("inactive", bypassed)
    }))
    return (
        <div className={className}>
            <section>
                <header><h1>Exciter</h1>{dropdown(exciter, 5)}</header>
                <div className="knobs">
                    <div className="row">{knob("intensity")}{knob("air")}{strokeKnob}</div>
                    <div className="row">{knob("position")}{knob("vibrato")}</div>
                </div>
            </section>
            <section>
                <header><h1>Object A</h1>{dropdown(objectA, 6)}</header>
                <div className="knobs">
                    <div className="row">{knob("dampingA", "Damping")}{knob("tuneA", "Tune")}</div>
                    <div className="row">{knob("widthA", "Width")}{knob("levelA", "Level")}</div>
                </div>
            </section>
            <section>
                <header><h1>Object B</h1>{dropdown(objectB, 7)}</header>
                {objectBKnobs}
            </section>
            <section>
                <header><h1>Out</h1>{routingDropdown}</header>
                <div className="knobs">
                    <div className="row">{coupleKnob}</div>
                    <div className="row">{knob("volume")}</div>
                </div>
            </section>
        </div>
    )
}
