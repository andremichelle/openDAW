import editorCss from "./DroneEditor.sass?inline"
import surfaceCss from "./DroneSurface.sass?inline"
import {isDefined} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {DroneMachine} from "./DroneMachine"
import {NamedFrequencies} from "./NamedFrequencies"
import {SoundChooser} from "./SoundChooser"
import type {SoundPlayer} from "./SoundPlayer"

const editorClass = Html.adoptStyleSheet(editorCss, "DroneEditor")
const surfaceClass = Html.adoptStyleSheet(surfaceCss, "DroneSurface")

type DroneKnob = readonly [path: string, label: string]

/** an instrument of one long tone with a picture to play it on */
export type DroneInstrument = {
    readonly name: string
    readonly icon: string
    /** its frequency without a change of pitch */
    readonly base: number
    readonly player: SoundPlayer
    /** the ten of the device */
    readonly knobs: ReadonlyArray<DroneKnob>
    /** all of them in its window, by what they change */
    readonly groups: ReadonlyArray<{ readonly name: string, readonly knobs: ReadonlyArray<DroneKnob> }>
    /** what the device chooses from a list, its window has it on the picture */
    readonly choice?: { readonly path: string, readonly names: ReadonlyArray<string> }
    readonly help: HelpDialog.Entries
    readonly picture: (machine: DroneMachine, large: boolean) => HTMLElement
}

/** the two pages of such an instrument */
export namespace DronePage {
    type Create = (context: PluginEditorContext) => DroneInstrument

    const playButton = (context: PluginEditorContext, machine: DroneMachine): HTMLElement => {
        const text: HTMLElement = <span/>
        const update = () => {text.textContent = machine.plays ? "■ Ausklingen" : "▶ Spielen"}
        context.lifecycle.own(machine.subscribe(update))
        update()
        return DefaultFactory.of(context).button(text, () => machine.toggle(), {framed: true, color: "green"})
    }

    const frequencies = ({edit, parameters}: PluginEditorContext, machine: DroneMachine): ReadonlyArray<PluginEditorContext.MenuEntry> => [
        ...NamedFrequencies.menu(hertz => edit(() => machine.tune(hertz))),
        {label: "Normale Stimmung", separatorBefore: true, action: () => edit(() => parameters.number("pitch").setValue(0))}
    ]

    const frequencyButton = (context: PluginEditorContext, machine: DroneMachine): HTMLElement =>
        DefaultFactory.of(context).menuButton(<span>Frequenzen</span>, () => frequencies(context, machine), {color: "blue", tinyTriangle: true})

    /** the device: a small picture beside its knobs */
    export const editor = (context: PluginEditorContext, create: Create): HTMLElement => {
        const {parameters, ui} = context
        const factory = DefaultFactory.of(context)
        const {name, icon, base, player, knobs, choice, help, picture} = create(context)
        const machine = new DroneMachine(context, base)
        ui.deviceMenu(() => [
            {label: "Klänge", separatorBefore: true, children: () => player.menu(context)},
            {label: "Frequenzen", children: () => frequencies(context, machine)}
        ], {last: true})
        return (
            <div className={editorClass} data-multi-touch>
                <div className="picture">{picture(machine, false)}</div>
                <div className="side">
                    <div className="sounds">{SoundChooser(context, player)}{playButton(context, machine)}</div>
                    <div className="knobs">
                        {knobs.map(([path, label]) => factory.knob(parameters.number(path), {label}))}
                    </div>
                    <div className="actions">
                        {frequencyButton(context, machine)}
                        {isDefined(choice) ? factory.parameterDropDown(parameters.number(choice.path), choice.names) : undefined}
                        {HelpDialog.button(context, name, help)}
                        {factory.button("Groß öffnen", () => ui.window({title: name, icon, width: 1040, height: 690},
                            windowed => surface(windowed, create)), {framed: true, color: "orange"})}
                    </div>
                </div>
            </div>
        )
    }

    /** its window: the picture large */
    export const surface = (context: PluginEditorContext, create: Create): HTMLElement => {
        const {parameters} = context
        const factory = DefaultFactory.of(context)
        const {name, base, player, groups, help, picture} = create(context)
        const machine = new DroneMachine(context, base)
        const pitch = parameters.number("pitch")
        const hertz = factory.valueLabel({
            min: base / 2, max: base * 2, step: 0.5, print: value => [NamedFrequencies.print(value), "Hz"],
            // what is typed may be any octave of it
            parse: text => {
                const value = parseFloat(text.replace(",", "."))
                return isDefined(value) && value > 0 ? value : undefined
            },
            get: () => machine.hertz,
            set: value => machine.tune(value)
        }, update => pitch.subscribe(() => update()))
        return (
            <div className={surfaceClass} data-multi-touch>
                <div className="name">
                    <span className="title">{name.toLowerCase()}</span>
                    <div className="sounds">{SoundChooser(context, player)}</div>
                    <div className="hertz">{hertz}</div>
                    {frequencyButton(context, machine)}
                    {playButton(context, machine)}
                    {HelpDialog.button(context, name, help)}
                </div>
                <div className="picture">{picture(machine, true)}</div>
                <div className="groups">
                    {groups.map(({name, knobs}) => (
                        <div className="group">
                            <span>{name}</span>
                            <div className="knobs">{knobs.map(([path, label]) => factory.knob(parameters.number(path), {label}))}</div>
                        </div>
                    ))}
                </div>
            </div>
        )
    }
}
