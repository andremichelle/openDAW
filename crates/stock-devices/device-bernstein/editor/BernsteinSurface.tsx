import css from "./BernsteinSurface.sass?inline"
import {Terminable, Terminator} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {KeyChoice} from "../../step-machine/editor/KeyChoice"
import {BernsteinChooser} from "./BernsteinChooser"
import {BernsteinDisplays} from "./BernsteinDisplays"
import {BernsteinHelp} from "./BernsteinHelp"
import {BernsteinKeys} from "./BernsteinKeys"
import {BernsteinLabels} from "./BernsteinLabels"

const className = Html.adoptStyleSheet(css, "BernsteinSurface")

/** the whole synthesizer in its window */
export namespace BernsteinSurface {
    const {Blocks, Characters, EchoTimes, Effects, Filters, LfoShapes, Oscillators, Voices, Voicings} = BernsteinLabels

    const knob = (context: PluginEditorContext, path: string, label: string): HTMLElement =>
        DefaultFactory.of(context).knob(context.parameters.number(path), {label})

    const choice = (context: PluginEditorContext, path: string, names: ReadonlyArray<string>): HTMLElement =>
        KeyChoice.ofParameter(context, context.parameters.number(path), names)

    // fills `element` again whenever the model changes
    const byModel = ({lifecycle, parameters, scope}: PluginEditorContext, path: string, element: HTMLElement,
                     content: (scoped: PluginEditorContext, model: number) => ReadonlyArray<HTMLElement>): HTMLElement => {
        const shown = lifecycle.own(new Terminator())
        lifecycle.own(parameters.number(path).catchupAndSubscribe(owner => {
            shown.terminate()
            const inner = scope()
            shown.own(Terminable.create(() => inner.terminate()))
            replaceChildren(element, ...content(inner.context, owner.getValue()))
        }))
        return element
    }

    const oscillators = (context: PluginEditorContext): HTMLElement => (
        <div className="panel oscillators">
            <div className="head"><span className="title">Töne</span>{choice(context, "oscillatorModel", Oscillators)}</div>
            {byModel(context, "oscillatorModel", <div className="blocks"/>, (scoped, model) => Blocks[model].map(({title, knobs}, index) => (
                <div className={Html.buildClassList("block", `knobs-${knobs.length}`, model > 0 && "wide")}>
                    <span>{title}</span>
                    <div>
                        {knobs.map(([path, label]) => knob(scoped, path, label))}
                        {model === 0 && index === 3
                            ? <div className="sync">{DefaultFactory.of(scoped).checkbox(scoped.parameters.boolean("sync"), "Sync B", {activeColor: "orange", pointer: true})}</div> : false}
                    </div>
                </div>
            )))}
        </div>
    )

    const filter = (context: PluginEditorContext): HTMLElement => (
        <div className="panel filter">
            <div className="head"><span className="title">Filter</span>{choice(context, "filterModel", Filters)}</div>
            <div className="body">
                <div className="screen">{BernsteinDisplays.filter(context)}</div>
                <div className="knobs">
                    {knob(context, "cutoff", "Filter")}
                    {knob(context, "resonance", "Resonanz")}
                    {knob(context, "drive", "Druck")}
                    {byModel(context, "filterModel", <div className="slot"/>, (scoped, model) => [knob(scoped, "character", Characters[model])])}
                    {knob(context, "highPass", "Bass weg")}
                    {knob(context, "filterEnvelope", "Hüllkurve")}
                    {knob(context, "filterKeys", "Tasten")}
                    {knob(context, "filterVelocity", "Anschlag")}
                </div>
            </div>
        </div>
    )

    const envelope = (context: PluginEditorContext, title: string, names: readonly [string, string, string, string], slot: number): HTMLElement => (
        <div className="panel">
            <div className="head"><span className="title">{title}</span></div>
            <div className="screen">{BernsteinDisplays.envelope(context, names, slot)}</div>
            <div className="knobs">
                {["Anstieg", "Abfall", "Halten", "Ausklang"].map((label, index) => knob(context, names[index], label))}
            </div>
        </div>
    )

    const lfo = (context: PluginEditorContext, title: string, shape: string, knobs: ReadonlyArray<readonly [string, string]>): HTMLElement => (
        <div className="panel">
            <div className="head"><span className="title">{title}</span></div>
            <div className="shapes">{choice(context, shape, LfoShapes)}</div>
            <div className="knobs">{knobs.map(([path, label]) => knob(context, path, label))}</div>
        </div>
    )

    export const create = (context: PluginEditorContext): HTMLElement => (
        <div className={className} data-multi-touch>
            <div className="name">
                <span className="brand">bernstein</span>
                {BernsteinChooser(context)}
                {HelpDialog.button(context, "Bernstein", BernsteinHelp)}
            </div>
            <div className="row sound">{oscillators(context)}{filter(context)}</div>
            <div className="row shapes">
                {envelope(context, "Lautstärke", ["attack", "decay", "sustain", "release"], 0)}
                {envelope(context, "Filter-Hüllkurve", ["filterAttack", "filterDecay", "filterSustain", "filterRelease"], 1)}
                {lfo(context, "Schwinger 1", "lfoAShape", [["lfoARate", "Tempo"], ["lfoADelay", "Später"], ["lfoAPitch", "Vibrato"], ["lfoAShapes", "Form"]])}
                {lfo(context, "Schwinger 2", "lfoBShape", [["lfoBRate", "Tempo"], ["lfoBFilter", "Filter"], ["lfoBVolume", "Tremolo"]])}
            </div>
            <div className="row end">
                <div className="panel">
                    <div className="head"><span className="title">Stimmen</span>{choice(context, "voicingMode", Voicings)}</div>
                    <div className="knobs">{Voices.map(([path, label]) => knob(context, path, label))}</div>
                </div>
                <div className="panel">
                    <div className="head"><span className="title">Raum</span><span>Echo-Takt</span>{choice(context, "echoTime", EchoTimes)}</div>
                    <div className="knobs">{Effects.map(([path, label]) => knob(context, path, label))}</div>
                </div>
            </div>
            {BernsteinKeys.create(context)}
        </div>
    )
}
