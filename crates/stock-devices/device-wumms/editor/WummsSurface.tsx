import css from "./WummsSurface.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {MachineTempo} from "../../step-machine/editor/MachineTempo"
import {MachineScreen} from "../../step-machine/editor/MachineScreen"
import {PianoRollButton} from "../../step-machine/editor/PianoRollButton"
import {WummsActions} from "./WummsActions"
import {WummsButtons} from "./WummsButtons"
import {WummsHelp} from "./WummsHelp"
import {WummsHints} from "./WummsHints"
import {WummsMachine} from "./WummsMachine"
import {WummsPlayer} from "./WummsSounds"

const className = Html.adoptStyleSheet(css, "WummsSurface")

/** the whole machine: knobs, display, buttons and keys where the hardware of this kind has them */
export namespace WummsSurface {
    export const create = (context: PluginEditorContext): HTMLElement => {
        const {lifecycle, parameters} = context
        const factory = DefaultFactory.of(context)
        const machine = new WummsMachine(context)
        const screen = new MachineScreen(context, machine.display.text, WummsHints)
        const knob = (path: string, size: "small" | "medium" | "large") =>
            <div className={`knob ${size}`}>{screen.explain(lifecycle, path, factory.knob(parameters.number(path)))}</div>
        const down: HTMLElement = <div className="shift">−</div>
        const up: HTMLElement = <div className="shift">+</div>
        const octave: HTMLElement = <div className="octave"><span>OCTAVE</span>{down}{up}</div>
        const shift = (element: HTMLElement, direction: -1 | 1) =>
            Events.subscribe(element, "pointerdown", () => machine.shiftOctave(direction))
        lifecycle.ownAll(
            shift(down, -1), shift(up, 1),
            machine.shift.active.catchupAndSubscribe(owner => octave.classList.toggle("shown", owner.getValue()))
        )
        return (
            <div className={className} data-multi-touch>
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
                            {factory.menuButton(<span>Klänge</span>, () => WummsPlayer.menu(context), {color: "blue", tinyTriangle: true})}
                        {PianoRollButton.create(context, () => WummsActions.pattern(context))}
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
                        <div className="tempo"><span>Tempo</span>{factory.numberInput(MachineTempo.model(context), MachineTempo.Range)}</div>
                        {knob("volume", "medium")}
                    </div>
                    <div className="display">{screen.element}</div>
                    <div className="buttons">{WummsButtons.create(context, machine)}</div>
                </div>
                {machine.keys.element}
            </div>
        )
    }
}
