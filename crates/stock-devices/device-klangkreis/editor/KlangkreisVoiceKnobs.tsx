import {clamp, Terminable, Terminator} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {NamedFrequencies} from "../../synth-parts/editor/NamedFrequencies"
import {KlangkreisFrequencies} from "./KlangkreisFrequencies"
import {KlangkreisKnobs} from "./KlangkreisKnobs"
import {KlangkreisMachine} from "./KlangkreisMachine"
import {KlangkreisVoices} from "./KlangkreisVoices"

/** the knobs of the voice touched last under its name and frequency, double tapped to type one */
export const KlangkreisVoiceKnobs = (context: PluginEditorContext, machine: KlangkreisMachine): HTMLElement => {
    const {lifecycle, parameters} = context
    const element: HTMLElement = <div className="voice"/>
    const shown = lifecycle.own(new Terminator())
    lifecycle.own(machine.voice.catchupAndSubscribe(owner => {
        shown.terminate()
        const scope = context.scope()
        shown.own(Terminable.create(() => scope.terminate()))
        const scoped = DefaultFactory.of(scope.context)
        const index = owner.getValue()
        const voice = KlangkreisVoices.All[index]
        const [tune, pitch] = [parameters.number(voice.tune), parameters.number("pitch")]
        const {Lowest, Highest, tuneTo} = KlangkreisFrequencies
        const hertz = scoped.valueLabel({
            min: Lowest / 2, max: Highest * 2, step: 1, print: value => [NamedFrequencies.print(value), "Hz"],
            get: () => machine.hertz(index),
            set: value => tune.setValue(clamp(tuneTo(index, value / 2 ** (pitch.getValue() / 12)), -12, 12))
        }, update => Terminable.many(tune.subscribe(() => update()), pitch.subscribe(() => update())))
        element.style.setProperty("--voice-color", `rgb(${voice.color})`)
        replaceChildren(element, <div className="title"><span>{voice.name}</span>{voice.pitched ? hertz : null}</div>,
            ...KlangkreisKnobs.ofVoice(voice).map(([path, label]) => scoped.knob(parameters.number(path), {label})))
    }))
    return element
}
