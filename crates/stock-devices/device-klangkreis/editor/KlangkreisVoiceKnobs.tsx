import {Terminable, Terminator} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {KlangkreisKnobs} from "./KlangkreisKnobs"
import {KlangkreisMachine} from "./KlangkreisMachine"
import {KlangkreisVoices} from "./KlangkreisVoices"

/** tuning and level of the voice touched last under its name */
export const KlangkreisVoiceKnobs = (context: PluginEditorContext, machine: KlangkreisMachine): HTMLElement => {
    const {lifecycle, parameters} = context
    const element: HTMLElement = <div className="voice"/>
    const shown = lifecycle.own(new Terminator())
    lifecycle.own(machine.voice.catchupAndSubscribe(owner => {
        shown.terminate()
        const scope = context.scope()
        shown.own(Terminable.create(() => scope.terminate()))
        const scoped = DefaultFactory.of(scope.context)
        const voice = KlangkreisVoices.All[owner.getValue()]
        element.style.setProperty("--voice-color", `rgb(${voice.color})`)
        replaceChildren(element, <span className="title">{voice.name}</span>,
            ...KlangkreisKnobs.ofVoice(voice).map(([path, label]) => scoped.knob(parameters.number(path), {label})))
    }))
    return element
}
