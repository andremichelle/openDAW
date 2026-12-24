import css from "./MachineStrip.sass?inline"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {Exec, isDefined, ObservableValue, Provider, Terminable, Terminator, ValueGuide} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import type {SoundPlayer} from "../../synth-parts/editor/SoundPlayer"
import {HelpDialog} from "./HelpDialog"
import {MachineHints, MachineScreen} from "./MachineScreen"
import {PianoRollButton} from "./PianoRollButton"

const className = Html.adoptStyleSheet(css, "MachineStrip")

type Construct = {
    name: string
    groups: Provider<ReadonlyArray<readonly [name: string, knobs: ReadonlyArray<string | readonly [path: string, label: string, guide?: ValueGuide.Options]>]>>
    /** draws the knobs again */
    regroup?: ObservableValue<number>
    display: ObservableValue<string>
    hints: MachineHints
    /** ready made sounds beside the patterns */
    sounds?: SoundPlayer
    menu: { readonly label: string, readonly entries: Provider<ReadonlyArray<PluginEditorContext.MenuEntry>> }
    /** what goes to the piano roll */
    pattern: Provider<PianoRollButton.Pattern>
    help: HelpDialog.Entries
    open: Exec
    buttons: ReadonlyArray<HTMLElement>
    keys: HTMLElement
}

/** a machine as a device: every knob in one row over the buttons and keys */
export const MachineStrip = (context: PluginEditorContext, {name, groups, regroup, display, hints, sounds, menu, pattern, help, open, buttons, keys}: Construct): HTMLElement => {
    const {parameters, ui, lifecycle} = context
    const factory = DefaultFactory.of(context)
    const screen = new MachineScreen(context, display, hints)
    const row: HTMLElement = <div className="knobs"/>
    const shown = lifecycle.own(new Terminator())
    const showKnobs = () => {
        shown.terminate()
        const scope = context.scope()
        shown.own(Terminable.create(() => scope.terminate()))
        const scoped = DefaultFactory.of(scope.context)
        replaceChildren(row, ...groups().map(([title, knobs]) => (
            <div className="group">
                <span>{title}</span>
                <div>{knobs.map(knob => typeof knob === "string"
                    ? screen.explain(scope.context.lifecycle, knob, scoped.knob(parameters.number(knob)))
                    : screen.explain(scope.context.lifecycle, knob[0], scoped.knob(parameters.number(knob[0]), {label: knob[1], guide: knob[2]})))}</div>
            </div>
        )))
    }
    showKnobs()
    if (isDefined(regroup)) {lifecycle.own(regroup.subscribe(showKnobs))}
    ui.deviceMenu(() => [
        {label: menu.label, separatorBefore: true, children: menu.entries},
        ...(isDefined(sounds) ? [{label: "Klänge", children: () => sounds.menu(context)}] : [])
    ], {last: true})
    return (
        <div className={className} data-multi-touch>
            {row}
            <div className="controls">
                <div className="side">
                    <div className="display">{screen.element}</div>
                    <div className="actions">
                        {factory.menuButton(<span>{menu.label}</span>, menu.entries, {color: "blue", tinyTriangle: true})}
                        {isDefined(sounds) && factory.menuButton(<span>Klänge</span>, () => sounds.menu(context), {color: "blue", tinyTriangle: true})}
                        {PianoRollButton.create(context, pattern)}
                        {HelpDialog.button(context, name, help)}
                        {factory.button("Groß öffnen", open, {framed: true, color: "orange"})}
                    </div>
                </div>
                <div className="buttons">{buttons}</div>
            </div>
            <div className="keys">{keys}</div>
        </div>
    )
}
