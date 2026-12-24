import css from "./ZappelDials.sass?inline"
import {Terminable, Terminator} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {Marble} from "../../synth-parts/editor/Marble"
import {ZappelLabels} from "./ZappelLabels"
import type {ZappelMachine} from "./ZappelMachine"
import {ZappelPattern} from "./ZappelPattern"

const className = Html.adoptStyleSheet(css, "ZappelDials")

/** the four coloured dials with their pages, what they turn follows the track and the mode */
export const ZappelDials = (context: PluginEditorContext, machine: ZappelMachine): HTMLElement => {
    const {lifecycle, parameters, scope} = context
    const {Colors, Mixer, Pages, Tracks} = ZappelLabels
    const shown = lifecycle.own(new Terminator())
    const sound = lifecycle.own(new Terminator())
    const dials: HTMLElement = <div className="dials"/>
    const state = {key: ""}
    const tabs = Pages.map(({name, hint}, index): HTMLElement => {
        const tab: HTMLElement = <div className="page">{name}</div>
        lifecycle.own(Events.subscribe(tab, "click", () => {
            machine.page.setValue(index)
            machine.info.show(name, hint)
            if (machine.mode.getValue() === "mixer") {machine.pressMode("mixer")}
        }))
        return tab
    })
    const show = () => {
        const track = machine.track.getValue()
        const mixes = machine.mode.getValue() === "mixer"
        const index = machine.page.getValue()
        const kind = parameters.number(ZappelPattern.pathOf(track, "Sound")).getValue()
        const key = mixes ? "mixer" : `${track} ${index} ${kind}`
        tabs.forEach((tab, at) => tab.classList.toggle("selected", !mixes && at === index))
        if (key === state.key) {return}
        state.key = key
        shown.terminate()
        const inner = scope()
        shown.own(Terminable.create(() => inner.terminate()))
        const page = mixes ? Mixer : Pages[index]
        const knobs = page.knobs ?? Tracks[track].sounds[kind].knobs
        replaceChildren(dials, ...knobs.map((knob, at) => {
            const path = mixes ? page.paths[at] : ZappelPattern.pathOf(track, page.paths[at])
            return machine.info.explain(inner.context.lifecycle, Marble(inner.context, Colors[at], path, knob), knob.label, knob.hint)
        }))
    }
    lifecycle.ownAll(
        machine.page.subscribe(show),
        machine.mode.subscribe(show),
        machine.track.catchupAndSubscribe(owner => {
            sound.terminate()
            sound.own(parameters.number(ZappelPattern.pathOf(owner.getValue(), "Sound")).subscribe(show))
            show()
        })
    )
    return <div className={className}>{dials}<div className="pages">{tabs}</div></div>
}
