import css from "./WummsSurface.sass?inline"
import {clamp, MutableObservableValue} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {WummsActions} from "./WummsActions"
import {WummsButtons} from "./WummsButtons"
import {WummsHelp} from "./WummsHelp"
import {WummsMachine} from "./WummsMachine"

const className = Html.adoptStyleSheet(css, "WummsSurface")

/** the whole machine: knobs, display, buttons and keys where the hardware of this kind has them */
export namespace WummsSurface {
    const tempoModel = ({project, edit}: PluginEditorContext): MutableObservableValue<number> => {
        const model: MutableObservableValue<number> = {
            getValue: () => Math.round(project.bpm.getValue()),
            setValue: bpm => edit(() => project.setTempo(clamp(bpm, 30, 600))),
            subscribe: observer => project.bpm.subscribe(() => observer(model)),
            catchupAndSubscribe: observer => project.bpm.catchupAndSubscribe(() => observer(model))
        }
        return model
    }

    export const create = (context: PluginEditorContext): HTMLElement => {
        const {lifecycle, parameters} = context
        const factory = DefaultFactory.of(context)
        const machine = new WummsMachine(context)
        const knob = (path: string, size: "small" | "medium" | "large") =>
            <div className={`knob ${size}`}>{factory.knob(parameters.number(path))}</div>
        const display: HTMLElement = <div className="display"/>
        const down: HTMLElement = <div className="shift">−</div>
        const up: HTMLElement = <div className="shift">+</div>
        const octave: HTMLElement = <div className="octave"><span>OCTAVE</span>{down}{up}</div>
        const shift = (element: HTMLElement, direction: -1 | 1) =>
            Events.subscribe(element, "pointerdown", () => machine.shiftOctave(direction))
        lifecycle.ownAll(
            shift(down, -1), shift(up, 1),
            machine.display.catchupAndSubscribe(owner => {display.textContent = owner.getValue()}),
            machine.func.catchupAndSubscribe(owner => octave.classList.toggle("shown", owner.getValue()))
        )
        return (
            <div className={className}>
                <div className="panel">
                    <div className="drive">
                        {knob("drive", "medium")}
                        {knob("tone", "medium")}
                    </div>
                    <div className="shape">
                        <div className="group"><span>PULSE</span>{knob("pulseColour", "small")}{knob("pulseLevel", "small")}</div>
                        <div className="group"><span>AMP</span>{knob("attack", "small")}{knob("decay", "small")}</div>
                    </div>
                    <div className="name">
                        <div className="actions">
                            {factory.menuButton(<span>Beats</span>, () => WummsActions.entries(context), {color: "blue", tinyTriangle: true})}
                            {HelpDialog.button(context, "Wumms", WummsHelp)}
                        </div>
                        <div className="title">wumms</div>
                        <div className="subtitle">KICK MACHINE</div>
                    </div>
                    <div className="resonator">
                        <span className="legend">RESONATOR</span>
                        <div className="pitch">{knob("pitch", "large")}{octave}</div>
                        {knob("bend", "medium")}
                        {knob("time", "medium")}
                    </div>
                    <div className="master">
                        {knob("accent", "small")}
                        {knob("swing", "small")}
                        <div className="tempo"><span>Tempo</span>{factory.numberInput(tempoModel(context), {min: 30, max: 600})}</div>
                        {knob("volume", "medium")}
                    </div>
                    {display}
                    <div className="buttons">{WummsButtons.create(context, machine)}</div>
                </div>
                <div className="keys">
                    {machine.keys.element}
                    <div className="legends">
                        <span className="roll">ROLL</span>
                        <span className="motion">MOTION SEQUENCE</span>
                        <span className="clear">CLEAR</span>
                    </div>
                </div>
            </div>
        )
    }
}
