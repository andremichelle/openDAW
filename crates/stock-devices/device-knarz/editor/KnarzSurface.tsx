import css from "./KnarzSurface.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {MachineTempo} from "../../step-machine/editor/MachineTempo"
import {KnarzActions} from "./KnarzActions"
import {KnarzButtons} from "./KnarzButtons"
import {KnarzHelp} from "./KnarzHelp"
import {KnarzMachine} from "./KnarzMachine"

const className = Html.adoptStyleSheet(css, "KnarzSurface")

/** the whole machine: knobs, display, buttons and keys where the hardware of this kind has them */
export namespace KnarzSurface {
    export const create = (context: PluginEditorContext): HTMLElement => {
        const {lifecycle, parameters} = context
        const factory = DefaultFactory.of(context)
        const machine = new KnarzMachine(context)
        const knob = (path: string, size: "small" | "medium" | "large") =>
            <div className={`knob ${size}`}>{factory.knob(parameters.number(path))}</div>
        const display: HTMLElement = <div className="display"/>
        lifecycle.own(machine.display.text.catchupAndSubscribe(owner => {display.textContent = owner.getValue()}))
        return (
            <div className={className} data-multi-touch>
                <div className="top">
                    <div className="title"><span>knarz</span><span>BASS MACHINE</span></div>
                    <div className="tempo"><span>Tempo</span>{factory.numberInput(MachineTempo.model(context), MachineTempo.Range)}</div>
                    <div className="group eg">
                        <span>EG</span>{knob("attack", "small")}{knob("decay", "small")}{knob("egInt", "small")}
                    </div>
                    <div className="actions">
                        {factory.menuButton(<span>Lines</span>, () => KnarzActions.entries(context), {color: "blue", tinyTriangle: true})}
                        {HelpDialog.button(context, "Knarz", KnarzHelp)}
                    </div>
                </div>
                <div className="middle">
                    <div className="group"><span/>{knob("octave", "medium")}</div>
                    <div className="group vcf"><span>VCF</span>{knob("peak", "medium")}{knob("cutoff", "large")}</div>
                    <div className="group two"><span>LFO</span>{knob("lfoRate", "medium")}{knob("lfoInt", "medium")}</div>
                    <div className="group three">
                        <span>VCO</span>{knob("pitch1", "small")}{knob("pitch2", "small")}{knob("pitch3", "small")}
                    </div>
                    <div className="group"><span/>{knob("volume", "medium")}</div>
                </div>
                <div className="buttons">
                    {display}
                    {KnarzButtons.create(context, machine)}
                </div>
                <div className="keys">
                    {machine.keys.element}
                    <div className="legends">
                        <span className="three">VCO GROUP</span>
                        <span className="three">LFO TARGET</span>
                        <span>LFO WAVE</span>
                        <span className="three">VCO WAVE</span>
                        <span className="two">EG</span>
                        <span className="four">CLEAR</span>
                    </div>
                </div>
            </div>
        )
    }
}
