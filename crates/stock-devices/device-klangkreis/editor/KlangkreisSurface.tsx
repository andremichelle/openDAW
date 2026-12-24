import css from "./KlangkreisSurface.sass?inline"
import {Terminable, Terminator} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {MachineTempo} from "../../step-machine/editor/MachineTempo"
import {KlangkreisActions} from "./KlangkreisActions"
import {KlangkreisBowls} from "./KlangkreisBowls"
import {KlangkreisButtons} from "./KlangkreisButtons"
import {KlangkreisHelp} from "./KlangkreisHelp"
import {KlangkreisKnobs} from "./KlangkreisKnobs"
import {KlangkreisMachine} from "./KlangkreisMachine"
import {KlangkreisVoices} from "./KlangkreisVoices"

const className = Html.adoptStyleSheet(css, "KlangkreisSurface")

/** the whole instrument: the bowls to play, their knobs over them, buttons and steps below */
export namespace KlangkreisSurface {
    export const create = (context: PluginEditorContext): HTMLElement => {
        const {lifecycle, parameters} = context
        const factory = DefaultFactory.of(context)
        const machine = new KlangkreisMachine(context)
        const display: HTMLElement = <div className="display"/>
        const voice: HTMLElement = <div className="voice"/>
        const shown = lifecycle.own(new Terminator())
        lifecycle.ownAll(
            machine.display.text.catchupAndSubscribe(owner => {display.textContent = owner.getValue()}),
            machine.voice.catchupAndSubscribe(owner => {
                shown.terminate()
                const scope = context.scope()
                shown.own(Terminable.create(() => scope.terminate()))
                const scoped = DefaultFactory.of(scope.context)
                const selected = KlangkreisVoices.All[owner.getValue()]
                replaceChildren(voice, <span className="title">{selected.name}</span>,
                    ...KlangkreisKnobs.ofVoice(selected).map(([path, label]) => scoped.knob(parameters.number(path), {label})))
            })
        )
        return (
            <div className={className} data-multi-touch>
                <div className="panel">
                    <div className="sound">
                        {[...KlangkreisKnobs.Sound, ...KlangkreisKnobs.Room].map(([path, label]) => factory.knob(parameters.number(path), {label}))}
                    </div>
                    {voice}
                    <div className="tempo"><span>Tempo</span>{factory.numberInput(MachineTempo.model(context), MachineTempo.Range)}</div>
                    <div className="side">
                        <div className="actions">
                            <span className="name">klangkreis</span>
                            {factory.menuButton(<span>Abläufe</span>, () => KlangkreisActions.entries(context), {color: "blue", tinyTriangle: true})}
                            {HelpDialog.button(context, "Klangkreis", KlangkreisHelp)}
                        </div>
                        {display}
                    </div>
                </div>
                <div className="bowls">{KlangkreisBowls(context, machine)}</div>
                <div className="buttons">{KlangkreisButtons.create(context, machine)}</div>
                <div className="keys">{machine.keys.element}</div>
            </div>
        )
    }
}
