import css from "./KesselEditor.sass?inline"
import {clamp, isDefined, Option, Terminable, Terminator} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {InfoLine} from "../../synth-parts/editor/InfoLine"
import {KesselActions} from "./KesselActions"
import {KesselHints} from "./KesselHints"
import {KesselPattern} from "./KesselPattern"
import {KesselSequencer} from "./KesselSequencer"
import {KesselSurface} from "./KesselSurface"
import {KesselVoices} from "./KesselVoices"

const className = Html.adoptStyleSheet(css, "KesselEditor")

// the device: the knobs of the selected voice, pads and steps; the window shows the whole machine
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, ui} = context
    const factory = DefaultFactory.of(context)
    const sequencer = new KesselSequencer(context)
    const patternIndex = parameters.number("patternIndex")
    const info = new InfoLine()
    info.show(...KesselHints.Start)
    const voice: HTMLElement = <div className="voice"/>
    const shown = lifecycle.own(new Terminator())
    lifecycle.own(sequencer.lane.catchupAndSubscribe(owner => {
        shown.terminate()
        const scope = context.scope()
        shown.own(Terminable.create(() => scope.terminate()))
        const scoped = DefaultFactory.of(scope.context)
        Option.wrap(KesselVoices.All.at(owner.getValue())).match({
            none: () => replaceChildren(voice, <div className="title">Accent</div>),
            some: ({name, knobs, sound}) => replaceChildren(voice,
                <div className="title">{name}</div>,
                ...knobs.map(path => KesselHints.explain(info, scope.context.lifecycle, path, scoped.knob(parameters.number(path)))),
                isDefined(sound) && KesselSurface.soundSwitch(scope.context, sound))
        })
    }))
    const element: HTMLElement = (
        <div className={className} data-multi-touch>
            <div className="top">
                {voice}
                <div className="info">{info.element}</div>
                <div className="globals">
                    {KesselHints.explain(info, lifecycle, "accent", factory.knob(parameters.number("accent"), {color: "red"}))}
                    {KesselHints.explain(info, lifecycle, "volume", factory.knob(parameters.number("volume"), {color: "green"}))}
                </div>
            </div>
            <div className="bar">
                <div className="field">
                    <span>Pattern</span>
                    {ui.parameter(factory.numberInput(patternIndex, {
                        strings: patternIndex.stringMapping, guard: value => clamp(value, 0, KesselPattern.Count - 1)
                    }), patternIndex, {change: false, offset: 2})}
                </div>
                {sequencer.controls()}
                <div className="open">
                    {factory.button("Groß öffnen", () => ui.window({title: "Kessel", icon: "DrumSet", width: 1040, height: 550},
                        windowed => KesselSurface.create(windowed)), {framed: true, color: "orange"})}
                </div>
            </div>
            <div className="pads">{sequencer.pads}</div>
            {sequencer.steps}
        </div>
    )
    ui.deviceMenu(() => [{
        label: "Pattern", separatorBefore: true, children: () => KesselActions.entries(context, sequencer.lane.getValue())
    }], {last: true})
    return element
}
