import css from "./ZappelSurface.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {MachineTempo} from "../../step-machine/editor/MachineTempo"
import {PianoRollButton} from "../../step-machine/editor/PianoRollButton"
import {ZappelDials} from "./ZappelDials"
import {ZappelHelp} from "./ZappelHelp"
import {ZappelButton, ZappelMachine, ZappelMode} from "./ZappelMachine"
import {ZappelPads} from "./ZappelPads"
import {ZappelRoll} from "./ZappelRoll"
import {ZappelStage} from "./ZappelStage"

const className = Html.adoptStyleSheet(css, "ZappelSurface")

/** the whole machine, its buttons where the hardware of this kind has them */
export namespace ZappelSurface {
    const Modes: ReadonlyArray<readonly [ZappelMode, string]> = [["ideas", "P  Ideen"], ["mixer", "Mischer"], ["tempo", "Takt & Tonart"], ["tricks", "Tricks"]]
    const Buttons: ReadonlyArray<ZappelButton> = ["record", "play", "stop", "minus", "plus", "shift"]

    export const create = (context: PluginEditorContext): HTMLElement => {
        const factory = DefaultFactory.of(context)
        const machine = new ZappelMachine(context)
        const modeButton = (mode: ZappelMode, label: string): HTMLElement => ZappelPads.single(context, machine,
            () => ({label, lit: machine.mode.getValue() === mode, color: "#dfe3ea"}), () => machine.pressMode(mode), () => machine.releaseMode())
        return (
            <div className={className} data-multi-touch>
                <div className="head">
                    <div className="brand">zappel</div>
                    {machine.info.element}
                    <div className="actions">
                        <span>Tempo</span>{factory.numberInput(MachineTempo.model(context), MachineTempo.Range)}
                        {PianoRollButton.create(context, () => ZappelRoll.pattern(context))}
                        {HelpDialog.button(context, "Zappel", ZappelHelp)}
                    </div>
                </div>
                <div className="top">
                    <div className="screen">
                        <div className="modes">{Modes.map(([mode, label]) => modeButton(mode, label))}</div>
                        {ZappelStage(context, machine)}
                    </div>
                    {ZappelDials(context, machine)}
                </div>
                <div className="line">
                    <div className="select">{modeButton("track", "Spur")}</div>
                    {ZappelPads.steps(context, machine)}
                </div>
                <div className="board">
                    <div className="controls">
                        {Buttons.map(name => ZappelPads.single(context, machine, () => machine.button(name), () => machine.press(name),
                            name === "shift" ? () => machine.releaseMode() : undefined))}
                    </div>
                    {ZappelPads.keys(context, machine)}
                </div>
            </div>
        )
    }
}
