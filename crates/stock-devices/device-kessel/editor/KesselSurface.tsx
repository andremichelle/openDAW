import css from "./KesselSurface.sass?inline"
import {isDefined} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {InfoLine} from "../../synth-parts/editor/InfoLine"
import {KeyChoice} from "../../step-machine/editor/KeyChoice"
import {KesselHints} from "./KesselHints"
import {KesselPattern} from "./KesselPattern"
import {KesselSequencer} from "./KesselSequencer"
import {KesselVoice, KesselVoices} from "./KesselVoices"

const className = Html.adoptStyleSheet(css, "KesselSurface")

/** the whole machine in a window: every voice with its knobs, the patterns and the steps */
export namespace KesselSurface {
    export const soundSwitch = (context: PluginEditorContext, {path, names}: NonNullable<KesselVoice["sound"]>): HTMLElement =>
        KeyChoice.ofParameter(context, context.parameters.number(path), names)

    export const create = (context: PluginEditorContext): HTMLElement => {
        const {lifecycle, parameters, ui} = context
        const factory = DefaultFactory.of(context)
        const sequencer = new KesselSequencer(context)
        const info = new InfoLine()
        info.show(...KesselHints.Start)
        const patternIndex = parameters.number("patternIndex")
        const patterns = Array.from({length: KesselPattern.Count}, (_, index): HTMLElement => {
            const button: HTMLElement = <div className="pattern">{String(index + 1)}</div>
            lifecycle.own(ui.choice(button, patternIndex, index))
            return button
        })
        lifecycle.own(patternIndex.catchupAndSubscribe(owner => patterns
            .forEach((button, index) => button.classList.toggle("selected", index === owner.getValue()))))
        return (
            <div className={className} data-multi-touch>
                <div className="top">
                    <div className="patterns">{patterns}</div>
                    <div className="bar">{sequencer.controls()}</div>
                    <div className="globals">{KesselHints.explain(info, lifecycle, "volume", factory.knob(parameters.number("volume"), {color: "green"}))}</div>
                </div>
                {info.element}
                <div className="voices">
                    {KesselVoices.All.map(({name, knobs, sound}, index) => (
                        <div className="voice">
                            <div className="name">{name}</div>
                            <div className="knobs">
                                {knobs.map(path => KesselHints.explain(info, lifecycle, path, factory.knob(parameters.number(path))))}
                            </div>
                            {isDefined(sound) && <div className="switch">{soundSwitch(context, sound)}</div>}
                            {sequencer.pads[index]}
                        </div>
                    ))}
                    <div className="voice">
                        <div className="name">Accent</div>
                        <div className="knobs">{KesselHints.explain(info, lifecycle, "accent", factory.knob(parameters.number("accent"), {color: "red", label: "Level"}))}</div>
                        {sequencer.pads[KesselVoices.Accent]}
                    </div>
                </div>
                <div className="steps">{sequencer.steps}</div>
            </div>
        )
    }
}
