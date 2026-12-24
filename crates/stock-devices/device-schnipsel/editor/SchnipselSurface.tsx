import css from "./SchnipselSurface.sass?inline"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {Terminable, Terminator} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {MachineTempo} from "../../step-machine/editor/MachineTempo"
import {MachineScreen} from "../../step-machine/editor/MachineScreen"
import {PianoRollButton} from "../../step-machine/editor/PianoRollButton"
import {SchnipselActions} from "./SchnipselActions"
import {SchnipselButtons} from "./SchnipselButtons"
import {SchnipselHelp} from "./SchnipselHelp"
import {SchnipselHints} from "./SchnipselHints"
import {SchnipselMachine} from "./SchnipselMachine"
import {SchnipselPattern} from "./SchnipselPattern"
import {SchnipselSlot} from "./SchnipselSlot"

const className = Html.adoptStyleSheet(css, "SchnipselSurface")

const Rows: ReadonlyArray<readonly [title: string, knobs: ReadonlyArray<readonly [name: string, label: string]>]> = [
    ["SAMPLE", [["Sample", "Sample"], ["Start", "Start Point"], ["Length", "Length"], ["HiCut", "Hi Cut"]]],
    ["PITCH", [["Speed", "Speed"], ["PitchInt", "EG Int"], ["PitchAttack", "Attack"], ["PitchDecay", "Decay"]]],
    ["AMP", [["Level", "Level"], ["Pan", "Pan"], ["Attack", "Attack"], ["Decay", "Decay"]]]
]

/** the whole machine: knobs, display, buttons and keys where the hardware of this kind has them */
export namespace SchnipselSurface {
    export const create = (context: PluginEditorContext): HTMLElement => {
        const {lifecycle, parameters} = context
        const factory = DefaultFactory.of(context)
        const machine = new SchnipselMachine(context)
        const screen = new MachineScreen(context, machine.display.text, SchnipselHints)
        const knob = (path: string, size: "medium" | "large", label?: string) =>
            <div className={`knob ${size}`}>{screen.explain(lifecycle, path, factory.knob(parameters.number(path), {label}))}</div>
        const matrix: HTMLElement = <div className="matrix"/>
        const slot: HTMLElement = <div className="slot"/>
        const shown = lifecycle.own(new Terminator())
        const showPart = (part: number) => {
            shown.terminate()
            const scope = context.scope()
            shown.own(Terminable.create(() => scope.terminate()))
            const scoped = DefaultFactory.of(scope.context)
            replaceChildren(matrix, ...Rows.flatMap(([title, knobs]) => [
                <span className="title">{title}</span>,
                ...knobs.map(([name, label]) => <div className="knob small">
                    {screen.explain(scope.context.lifecycle, name, scoped.knob(SchnipselPattern.knobOf(context, part, name), {label, guide: name === "Sample" ? SchnipselPattern.SampleGuide : undefined}))}
                </div>)
            ]))
            replaceChildren(slot,
                <span className="part">PART {String(part + 1)}</span>,
                SchnipselSlot(scope.context, part),
                <div className="delay">{screen.explain(scope.context.lifecycle, "Delay", scoped.knob(SchnipselPattern.knobOf(context, part, "Delay"), {label: "Delay"}))}</div>
            )
        }
        lifecycle.ownAll(
            SchnipselPattern.selected(context).catchupAndSubscribe(owner => showPart(owner.getValue()))
        )
        return (
            <div className={className} data-multi-touch>
                <div className="head">
                    <span className="name">schnipsel</span>
                    {slot}
                    <div className="actions">
                        {factory.menuButton(<span>Beats</span>, () => SchnipselActions.entries(context), {color: "blue", tinyTriangle: true})}
                        {PianoRollButton.create(context, () => SchnipselActions.pattern(context))}
                        {HelpDialog.button(context, "Schnipsel", SchnipselHelp)}
                    </div>
                </div>
                <div className="panel">
                    <div className="isolator">
                        <span className="legend">ISOLATOR</span>
                        <div className="knobs">{knob("bass", "large")}{knob("treble", "large")}</div>
                        <div className="display">{screen.element}</div>
                    </div>
                    {matrix}
                    <div className="right">
                        <div className="master">
                            <div className="tempo"><span>Tempo</span>{factory.numberInput(MachineTempo.model(context), MachineTempo.Range)}</div>
                            {knob("swing", "medium")}
                            {knob("reverbMix", "medium", "Reverb Mix")}
                            {knob("volume", "medium")}
                        </div>
                        <div className="buttons">{SchnipselButtons.create(context, machine)}</div>
                    </div>
                </div>
                <div className="keys">{machine.keys.element}</div>
            </div>
        )
    }
}
