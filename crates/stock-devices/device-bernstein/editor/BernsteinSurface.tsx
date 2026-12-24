import css from "./BernsteinSurface.sass?inline"
import {DefaultObservableValue, int, Subscription, Terminable, Terminator} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {KeyChoice} from "../../step-machine/editor/KeyChoice"
import {SoundChooser} from "../../synth-parts/editor/SoundChooser"
import {BernsteinDisplays} from "./BernsteinDisplays"
import {BernsteinHelp} from "./BernsteinHelp"
import {InfoLine} from "../../synth-parts/editor/InfoLine"
import {PianoKeys} from "../../synth-parts/editor/PianoKeys"
import {BernsteinLabels} from "./BernsteinLabels"
import {BernsteinPlayer} from "./BernsteinPlayer"
import {BernsteinSounds} from "./BernsteinSounds"
import {BernsteinTiles} from "./BernsteinTiles"

const className = Html.adoptStyleSheet(css, "BernsteinSurface")

/** the synthesizer in its window: one page at a time above the keys, a line says what a control does */
export namespace BernsteinSurface {
    const {Blend, Blocks, Filters, Knobs, LfoShapes, LfoSyncs, Orders, Oscillators, OscillatorKnobs, PageHints, Pages, Play, Times, Voicings} = BernsteinLabels

    type Page = (context: PluginEditorContext, info: InfoLine) => HTMLElement
    type Follow = (observer: (value: int) => void) => Subscription

    // builds the content of `element` again for every value
    const swap = ({lifecycle, scope}: PluginEditorContext, element: HTMLElement, follow: Follow,
                  content: (scoped: PluginEditorContext, value: int) => ReadonlyArray<HTMLElement>): HTMLElement => {
        const shown = lifecycle.own(new Terminator())
        lifecycle.own(follow(value => {
            shown.terminate()
            const inner = scope()
            shown.own(Terminable.create(() => inner.terminate()))
            replaceChildren(element, ...content(inner.context, value))
        }))
        return element
    }

    const byParameter = ({parameters}: PluginEditorContext, path: string): Follow =>
        observer => parameters.number(path).catchupAndSubscribe(owner => observer(owner.getValue()))

    const knob = (context: PluginEditorContext, info: InfoLine, path: string, [label, hint] = Knobs[path]): HTMLElement =>
        info.explain(context.lifecycle, DefaultFactory.of(context).knob(context.parameters.number(path), {label}), label, hint)

    const choice = (context: PluginEditorContext, path: string, names: ReadonlyArray<string>): HTMLElement =>
        KeyChoice.ofParameter(context, context.parameters.number(path), names)

    const line = (title: string, control: HTMLElement): HTMLElement => <div className="line"><span>{title}</span>{control}</div>

    const panel = (title: string, ...content: ReadonlyArray<HTMLElement>): HTMLElement => (
        <div className="panel"><span className="title">{title}</span>{content}</div>
    )

    const knobs = (context: PluginEditorContext, info: InfoLine, ...paths: ReadonlyArray<string>): HTMLElement =>
        <div className="knobs">{paths.map(path => knob(context, info, path))}</div>

    const play: Page = (context, info) => {
        const {lifecycle, parameters, project} = context
        const factory = DefaultFactory.of(context)
        const current = BernsteinSounds.findIndex(({sounds}) => sounds.some(sound => BernsteinPlayer.matches(context, sound)))
        // the first group is the plain sound
        const group = lifecycle.own(new DefaultObservableValue<int>(Math.max(current - 1, 0)))
        const groups = BernsteinSounds.slice(1)
        const tiles = swap(context, <div className="sounds"/>, observer => group.catchupAndSubscribe(owner => observer(owner.getValue())), (scoped, index) => {
            const {sounds} = groups[index]
            const {element, select} = BernsteinTiles.create(sounds.map(({name}) => [name]), 3, (tile, at) =>
                scoped.lifecycle.own(Events.subscribe(tile, "click", () => BernsteinPlayer.apply(context, sounds[at]))))
            const update = () => select(sounds.findIndex(sound => BernsteinPlayer.matches(context, sound)))
            scoped.lifecycle.own(project.subscribeToUpdates(update))
            update()
            return [element]
        })
        const tabs = lifecycle.own(new Terminator())
        return (
            <div className="page play">
                <div className="browser">
                    <div className="panel">
                        {KeyChoice.ofValue(tabs, group, groups.map(({name}) => name))}
                        {tiles}
                    </div>
                    <div className="screen">{BernsteinDisplays.wave(context)}</div>
                </div>
                <div className="panel large">
                    {Play.map(([path, label, low, high]) => info.explain(lifecycle, (
                        <div className="macro">
                            {factory.knob(parameters.number(path), {label})}
                            <div className="ends"><span>{low}</span><span>{high}</span></div>
                        </div>
                    ), label, Knobs[path][1]))}
                </div>
            </div>
        )
    }

    const oscillators: Page = (context, info) => (
        <div className="page tones">
            {BernsteinTiles.ofParameter(context, "oscillatorModel", Oscillators, 3)}
            {swap(context, <div className="blocks"/>, byParameter(context, "oscillatorModel"), (scoped, model) => Blocks[model].map(({title, knobs}, index) => (
                <div className={Html.buildClassList("panel", model > 0 && "wide")}>
                    <span className="title">{title}</span>
                    <div className="knobs">
                        {knobs.map(path => knob(scoped, info, path, OscillatorKnobs[model][path]))}
                    </div>
                    {model === 0 && index === 3 ? info.explain(scoped.lifecycle, (
                        <div className="sync">
                            {DefaultFactory.of(scoped).checkbox(scoped.parameters.boolean("sync"), "Sync: B folgt A", {activeColor: "orange", pointer: true})}
                        </div>
                    ), "Sync", "Ton B startet immer mit Ton A neu. Dreh dann Schub B auf") : false}
                </div>
            )))}
        </div>
    )

    const filter: Page = (context, info) => (
        <div className="page filter">
            {BernsteinTiles.ofParameter(context, "filterModel", Filters, 4)}
            <div className="screen">{BernsteinDisplays.filter(context, true)}</div>
            <div className="panel">
                <div className="knobs">
                    {["cutoff", "resonance", "drive"].map(path => knob(context, info, path))}
                    {swap(context, <div className="slot"/>, byParameter(context, "filterModel"), (scoped, model) =>
                        [knob(scoped, info, "character", model < 2 ? Knobs.character : Blend)])}
                    {["feedback", "highPass", "filterEnvelope", "filterKeys", "filterVelocity"].map(path => knob(context, info, path))}
                </div>
            </div>
        </div>
    )

    const envelopes: Page = (context, info) => (
        <div className="page two">
            {panel("Lautstärke",
                <div className="screen">{BernsteinDisplays.envelope(context, ["attack", "decay", "sustain", "release"], 0)}</div>,
                knobs(context, info, "attack", "decay", "sustain", "release", "velocity"))}
            {panel("Helligkeit (Filter)",
                <div className="screen">{BernsteinDisplays.envelope(context, ["filterAttack", "filterDecay", "filterSustain", "filterRelease"], 1)}</div>,
                knobs(context, info, "filterAttack", "filterDecay", "filterSustain", "filterRelease", "filterEnvelope"))}
        </div>
    )

    const movement: Page = (context, info) => (
        <div className="page moves">
            {panel("Spielt Akkorde als Muster (Arpeggio)",
                <div className="arpeggio">
                    <div>
                        {line("Richtung", choice(context, "arpeggio", Orders))}
                        {line("Schritte", choice(context, "arpeggioTime", Times))}
                    </div>
                    {knobs(context, info, "arpeggioOctaves", "arpeggioLength")}
                </div>)}
            <div className="two">
                {panel("Schwinger für den Ton",
                    line("Form", choice(context, "lfoAShape", LfoShapes)),
                    knobs(context, info, "lfoARate", "lfoADelay", "lfoAPitch", "lfoAShapes"))}
                {panel("Schwinger für den Klang",
                    line("Form", choice(context, "lfoBShape", LfoShapes)),
                    line("Takt", choice(context, "lfoBSync", LfoSyncs)),
                    knobs(context, info, "lfoBRate", "lfoBFilter", "lfoBVolume"))}
            </div>
        </div>
    )

    const room: Page = (context, info) => (
        <div className="page room">
            {panel("Stimmen",
                <div className="voices">
                    {line("Spielt", choice(context, "voicingMode", Voicings))}
                    {knobs(context, info, "unison", "detune", "width", "glide", "drift")}
                </div>)}
            <div className="effects">
                {panel("Chor", knobs(context, info, "chorus", "chorusRate"))}
                {panel("Phaser", knobs(context, info, "phaser", "phaserRate"))}
                {panel("Hall", knobs(context, info, "hall", "hallSize"))}
                {panel("Ausgang", knobs(context, info, "volume"))}
            </div>
            {panel("Echo",
                <div className="voices">
                    {line("Abstand", choice(context, "echoTime", Times))}
                    {knobs(context, info, "echo", "echoFeedback")}
                </div>)}
        </div>
    )

    const Contents: ReadonlyArray<Page> = [play, oscillators, filter, envelopes, movement, room]

    export const create = (context: PluginEditorContext): HTMLElement => {
        const {lifecycle} = context
        const factory = DefaultFactory.of(context)
        const page = lifecycle.own(new DefaultObservableValue<int>(0))
        const info = new InfoLine()
        return (
            <div className={className} data-multi-touch>
                <div className="name">
                    <span className="brand">bernstein</span>
                    {SoundChooser(context, BernsteinPlayer)}
                    <div className="actions">
                        {factory.button("Überrasch mich", () => BernsteinPlayer.surprise(context), {framed: true, color: "orange"})}
                        {HelpDialog.button(context, "Bernstein", BernsteinHelp)}
                    </div>
                </div>
                <div className="tabs">
                    {KeyChoice.ofValue(lifecycle.own(new Terminator()), page, Pages)}
                    {info.element}
                </div>
                {swap(context, <div className="content"/>, observer => page.catchupAndSubscribe(owner => observer(owner.getValue())), (scoped, index) => {
                    info.show(Pages[index], PageHints[index])
                    return [Contents[index](scoped, info)]
                })}
                {PianoKeys.create(context)}
            </div>
        )
    }
}
