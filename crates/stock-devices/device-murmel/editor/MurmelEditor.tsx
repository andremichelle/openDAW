import css from "./MurmelEditor.sass?inline"
import {Terminable, Terminator} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {Marble} from "../../synth-parts/editor/Marble"
import {SoundChooser} from "../../synth-parts/editor/SoundChooser"
import {MurmelHelp} from "./MurmelHelp"
import {MurmelLabels} from "./MurmelLabels"
import {MurmelPainter} from "./MurmelPainter"
import {MurmelPicture} from "./MurmelPicture"
import {MurmelPlayer} from "./MurmelPlayer"
import {MurmelSurface} from "./MurmelSurface"

const className = Html.adoptStyleSheet(css, "MurmelEditor")

// the device: the sound, its picture and its four marbles, the window shows everything
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, scope, ui} = context
    const {Games, Machines, Pages} = MurmelLabels
    const turned = lifecycle.own(new Terminator())
    const marbles: HTMLElement = <div className="marbles"/>
    const game: HTMLElement = <div className="game"/>
    ui.deviceMenu(() => [{label: "Klänge", separatorBefore: true, children: () => MurmelPlayer.menu(context)}], {last: true})
    lifecycle.ownAll(
        parameters.number("machine").catchupAndSubscribe(owner => {
            turned.terminate()
            const inner = scope()
            turned.own(Terminable.create(() => inner.terminate()))
            replaceChildren(marbles, ...Machines[owner.getValue()].knobs.map((knob, index) => Marble(inner.context, MurmelPainter.Colors[index], Pages[0].paths[index], knob)))
        }),
        parameters.number("game").catchupAndSubscribe(owner => {
            const kind = owner.getValue()
            game.textContent = kind === 0 ? "Du spielst selbst" : `Spiel: ${Games[kind].name}`
        })
    )
    return (
        <div className={className} data-multi-touch>
            <div className="side">
                <div className="sounds">{SoundChooser(context, MurmelPlayer)}</div>
                {game}
                <div className="actions">
                    {HelpDialog.button(context, "Murmel", MurmelHelp)}
                    {DefaultFactory.of(context).button("Groß öffnen", () => ui.window({title: "Murmel", icon: "Piano", width: 1040, height: 690},
                        windowed => MurmelSurface.create(windowed)), {framed: true, color: "orange"})}
                </div>
            </div>
            {MurmelPicture(context, 0)}
            {marbles}
        </div>
    )
}
