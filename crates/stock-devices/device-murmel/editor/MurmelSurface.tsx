import css from "./MurmelSurface.sass?inline"
import {DefaultObservableValue, int, isDefined, Terminable, Terminator} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {InfoLine} from "../../synth-parts/editor/InfoLine"
import {Marble} from "../../synth-parts/editor/Marble"
import {PianoKeys} from "../../synth-parts/editor/PianoKeys"
import {SoundChooser} from "../../synth-parts/editor/SoundChooser"
import {MurmelHelp} from "./MurmelHelp"
import {MurmelLabels} from "./MurmelLabels"
import {MurmelPainter} from "./MurmelPainter"
import {MurmelPicture} from "./MurmelPicture"
import {MurmelPlayer} from "./MurmelPlayer"

const className = Html.adoptStyleSheet(css, "MurmelSurface")

/** the toy in its window: a picture, four marbles that move what it shows, and keys */
export namespace MurmelSurface {
    const {Pages, Targets, knobsOf} = MurmelLabels

    const button = ({lifecycle}: PluginEditorContext, text: string, action: () => void): HTMLElement => {
        const element: HTMLElement = <div className="button">{text}</div>
        lifecycle.own(Events.subscribe(element, "click", action))
        return element
    }

    // chooses a kind and puts its knobs where it sounds good
    const choose = ({edit, parameters}: PluginEditorContext, {choice, paths}: MurmelLabels.Page, index: int): void => edit(() => {
        if (!isDefined(choice) || parameters.number(choice.path).getValue() === index) {return}
        parameters.number(choice.path).setValue(index)
        choice.kinds[index].start.forEach((value, knob) => parameters.number(paths[knob]).setValue(value))
    })

    const choices = (context: PluginEditorContext, page: MurmelLabels.Page): HTMLElement => {
        const {lifecycle, parameters, ui} = context
        const {choice} = page
        const parameter = parameters.number(choice?.path ?? "wobbleTarget")
        const names: ReadonlyArray<readonly [string, string]> = choice?.kinds.map(({name, hint}) => [name, hint] as const)
            ?? Targets.map((name, index) => [name, index < 4 ? "Diese Murmel auf der Seite Klang" : ""])
        const tiles = names.map(([name, hint], index): HTMLElement => {
            const tile: HTMLElement = <div className="choice">{name}{hint === "" ? false : <small>{hint}</small>}</div>
            lifecycle.own(isDefined(choice) ? Events.subscribe(tile, "click", () => choose(context, page, index)) : ui.choice(tile, parameter, index))
            return tile
        })
        lifecycle.own(parameter.catchupAndSubscribe(owner => tiles.forEach((tile, index) => tile.classList.toggle("selected", index === owner.getValue()))))
        return ui.parameter(<div className="choices">{tiles}{choice?.path === "game" ? hold(context) : false}</div>, parameter, {change: false})
    }

    const hold = ({lifecycle, parameters, ui}: PluginEditorContext): HTMLElement => {
        const parameter = parameters.boolean("hold")
        const element: HTMLElement = <div className="choice hold">Festhalten<small>Töne bleiben, auch ohne Finger</small></div>
        lifecycle.own(parameter.catchupAndSubscribe(owner => element.classList.toggle("on", owner.getValue())))
        return ui.parameter(element, parameter)
    }

    export const create = (context: PluginEditorContext): HTMLElement => {
        const {lifecycle, parameters, scope} = context
        const page = lifecycle.own(new DefaultObservableValue<int>(0))
        const shown = lifecycle.own(new Terminator())
        const turned = lifecycle.own(new Terminator())
        const info = new InfoLine()
        const stage: HTMLElement = <div className="stage"/>
        const marbles: HTMLElement = <div className="marbles"/>
        const tabs = Pages.map(({name}, index): HTMLElement => {
            const tab: HTMLElement = <div className="page">{name}</div>
            lifecycle.own(Events.subscribe(tab, "click", () => page.setValue(index)))
            return tab
        })
        const dots = MurmelPainter.Colors.map((color): HTMLElement => {
            const dot: HTMLElement = <i/>
            dot.style.setProperty("--dot", color)
            return dot
        })
        const turn = (current: MurmelLabels.Page, kind: int) => {
            turned.terminate()
            const inner = scope()
            turned.own(Terminable.create(() => inner.terminate()))
            replaceChildren(marbles, ...knobsOf(current, kind).map((knob, index) =>
                info.explain(inner.context.lifecycle, Marble(inner.context, MurmelPainter.Colors[index], current.paths[index], knob), knob.label, knob.hint)))
        }
        lifecycle.own(page.catchupAndSubscribe(owner => {
            const index = owner.getValue()
            const current = Pages[index]
            shown.terminate()
            const inner = scope()
            shown.own(Terminable.create(() => inner.terminate()))
            tabs.forEach((tab, at) => tab.classList.toggle("selected", at === index))
            info.show(current.name, current.hint)
            const picture = MurmelPicture(inner.context, index)
            const chooses = isDefined(current.choice) || current.paths[0] === "wobbleRate"
            stage.classList.toggle("wide", !chooses)
            replaceChildren(stage, picture, ...(chooses ? [choices(inner.context, current)] : []))
            if (isDefined(current.choice)) {
                inner.context.lifecycle.own(parameters.number(current.choice.path).catchupAndSubscribe(owner => turn(current, owner.getValue())))
            } else {
                turn(current, 0)
            }
        }))
        return (
            <div className={className} data-multi-touch>
                <div className="head">
                    <div className="brand">murmel{dots}</div>
                    <div className="sounds">{SoundChooser(context, MurmelPlayer)}</div>
                    <div className="actions">
                        {button(context, "Würfeln", () => MurmelPlayer.surprise(context))}
                        <div className="help">{HelpDialog.button(context, "Murmel", MurmelHelp)}</div>
                    </div>
                </div>
                <div className="tabs">
                    <div className="pages">{tabs}</div>
                    <div className="info">{info.element}</div>
                </div>
                {stage}
                {marbles}
                {PianoKeys.create(context, true)}
            </div>
        )
    }
}
