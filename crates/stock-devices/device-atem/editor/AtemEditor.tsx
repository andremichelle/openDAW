import css from "./AtemEditor.sass?inline"
import headerCss from "./AtemHeaderButton.sass?inline"
import {Arrays, int, Terminable} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {AtemHelp} from "./AtemHelp"
import {AtemNames} from "./AtemNames"
import {BoreDisplay} from "./BoreDisplay"

const className = Html.adoptStyleSheet(css, "AtemEditor")
const headerClassName = Html.adoptStyleSheet(headerCss, "AtemHeaderButton")

type Cell = { u: int, v: int }

export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, ui} = context
    const factory = DefaultFactory.of(context)
    const number = (path: string) => parameters.number(path)
    const [mouthpiece, bore, voicing, mute, bugle, tuning, drone] =
        ["mouthpiece", "bore", "voicing", "mute", "bugle", "tuning", "drone"].map(number)
    const place = ({u: column, v: row}: Cell) => `row-${row + 1} column-${column + 1}`
    const namesOf = (parameter: PluginEditorContext.Parameter<number>, count: int): ReadonlyArray<string> =>
        Arrays.create(index => parameter.stringMapping.x(index).value, count)
    const explained = (path: string, control: HTMLElement): HTMLElement => {
        lifecycle.own(ui.tooltip(control, () => AtemHelp.of(path, mouthpiece.getControlledValue())))
        return control
    }
    const dragControl = (path: string, cell: Cell, title: HTMLElement = <h3>{number(path).name}</h3>): HTMLElement => explained(path, (
        <div className={`control ${place(cell)}`}>
            {title}
            {factory.parameterLabel(number(path))}
        </div>
    ))
    const menuControl = (path: string, count: int, cell: Cell): HTMLElement => explained(path, (
        <div className={`control ${place(cell)}`}>
            <h3>{number(path).name}</h3>
            {factory.parameterLabel(number(path), {menu: namesOf(number(path), count)})}
        </div>
    ))
    const section = (name: string, color: string, rows: [int, int], edge: string) => [
        <section className={`${edge} rows-${rows[0]}-${rows[1]} color-${color}`}/>,
        <h3 className={`rotated ${edge} rows-${rows[0]}-${rows[1]} color-${color}`}>{name}</h3>
    ]
    const boreText = () => AtemNames.boreName(mouthpiece.getControlledValue(), bore.getControlledValue())
    const boreEntries = (): ReadonlyArray<PluginEditorContext.MenuEntry> =>
        AtemNames.boreChoices(mouthpiece.getControlledValue()).map(index => ({
            label: AtemNames.boreName(mouthpiece.getControlledValue(), index),
            checked: AtemNames.boreName(mouthpiece.getControlledValue(), index) === boreText(),
            action: () => context.edit(() => bore.setValue(index))
        }))
    const boreMenu: HTMLElement = ui.parameter(factory.valueMenu(boreText, boreEntries,
        update => Terminable.many(mouthpiece.subscribe(update), bore.subscribe(update))), bore, {change: false})
    const stiffnessTitle: HTMLElement = <h3/>
    const stiffnessControl = dragControl("stiffness", {u: 1, v: 0}, stiffnessTitle)
    const boreControl = explained("bore", <div className={`control ${place({u: 0, v: 0})}`}><h3>{bore.name}</h3>{boreMenu}</div>)
    const taperControl = dragControl("position", {u: 1, v: 0})
    const partialControl = dragControl("harmonic", {u: 1, v: 2})
    const diameterControl = dragControl("diameter", {u: 0, v: 2})
    const glideControl = dragControl("glide", {u: 0, v: 8})
    const lossControl = dragControl("loss", {u: 1, v: 2})
    const holesControl = dragControl("holes", {u: 0, v: 4})
    const bellControl = dragControl("bell", {u: 1, v: 4})
    const muteControl = menuControl("mute", 5, {u: 1, v: 6})
    const wahControl = dragControl("wah", {u: 1, v: 8})
    const rootControl = menuControl("root", 12, {u: 1, v: 0})
    const bugleControl = menuControl("bugle", 2, {u: 0, v: 2})
    const formantControl = dragControl("formant", {u: 1, v: 6})
    const droneNoteControl = dragControl("droneNote", {u: 1, v: 4})
    const dronePipesControl = menuControl("droneInterval", 3, {u: 0, v: 6})
    const voicingText: HTMLElement = <span className={headerClassName}/>
    lifecycle.own(voicing.catchupAndSubscribe(owner => voicingText.textContent = owner.getPrintValue().value))
    ui.header(ui.parameter(factory.button(voicingText, () => context.edit(() => voicing.setValue(1 - voicing.getValue())),
        {framed: false, color: "orange", pointer: true, tooltip: "Mono with legato glide, or Poly"}), voicing, {change: false}))
    const refresh = () => {
        const kind = mouthpiece.getControlledValue()
        const lips = AtemNames.isLips(kind)
        const vessel = kind === AtemNames.Vessel
        const bugled = lips && bugle.getControlledValue() === 1
        const silentDrone = drone.getControlledValue() === 0
        stiffnessTitle.textContent = AtemNames.StiffnessNames[kind] ?? AtemNames.StiffnessNames[0]
        boreControl.classList.toggle("inactive", vessel)
        taperControl.classList.toggle("inactive", vessel || AtemNames.isJet(kind) || bore.getControlledValue() !== 1)
        partialControl.classList.toggle("inactive", kind !== AtemNames.Lips || bugled)
        for (const control of [diameterControl, lossControl, holesControl, bellControl]) {control.classList.toggle("inactive", vessel)}
        glideControl.classList.toggle("inactive", voicing.getControlledValue() !== 0)
        muteControl.classList.toggle("inactive", !lips)
        wahControl.classList.toggle("inactive", !lips || mute.getControlledValue() < 3)
        bugleControl.classList.toggle("inactive", !lips)
        formantControl.classList.toggle("inactive", kind !== AtemNames.Didgeridoo)
        rootControl.classList.toggle("inactive", tuning.getControlledValue() === 0 && !bugled)
        droneNoteControl.classList.toggle("inactive", silentDrone)
        dronePipesControl.classList.toggle("inactive", silentDrone)
    }
    lifecycle.ownAll(...[mouthpiece, bore, voicing, mute, bugle, tuning, drone].map(parameter => parameter.subscribe(refresh)))
    refresh()
    return (
        <div className={className}>
            <BoreDisplay context={context}/>
            <div className="labels">
                {section("SOURCE", "blue", [1, 7], "first")}
                {section("BLOW", "purple", [7, 9], "middle")}
                {section("PLAY", "orange", [9, 11], "last")}
                {menuControl("mouthpiece", AtemNames.Mouthpieces.length, {u: 0, v: 0})}
                {stiffnessControl}
                {dragControl("breath", {u: 0, v: 2})}
                {dragControl("overblow", {u: 1, v: 2})}
                {dragControl("noise", {u: 0, v: 4})}
                {dragControl("velocity", {u: 1, v: 4})}
                {dragControl("attack", {u: 0, v: 6})}
                {dragControl("release", {u: 1, v: 6})}
                {glideControl}
                {dragControl("detune", {u: 1, v: 8})}
            </div>
            <div className="labels">
                {section("BORE", "green", [1, 7], "first")}
                {section("VIBRATO", "yellow", [7, 11], "last")}
                {boreControl}
                {taperControl}
                {diameterControl}
                {lossControl}
                {holesControl}
                {bellControl}
                {dragControl("vibrato", {u: 0, v: 6})}
                {dragControl("vibratoType", {u: 1, v: 6})}
                {dragControl("rate", {u: 0, v: 8})}
                {dragControl("delay", {u: 1, v: 8})}
            </div>
            <div className="labels">
                {section("PHRASE", "red", [1, 7], "first")}
                {section("COLOR", "purple", [7, 11], "last")}
                {menuControl("articulation", 5, {u: 0, v: 0})}
                {dragControl("curve", {u: 1, v: 0})}
                {dragControl("scoop", {u: 0, v: 2})}
                {dragControl("fall", {u: 1, v: 2})}
                {dragControl("clicks", {u: 0, v: 4})}
                {dragControl("shade", {u: 1, v: 4})}
                {dragControl("growl", {u: 0, v: 6})}
                {muteControl}
                {dragControl("flutter", {u: 0, v: 8})}
                {wahControl}
            </div>
            <div className="labels">
                {section("TUNE", "blue", [1, 5], "first")}
                {section("DRONE", "green", [5, 9], "middle")}
                {section("OUT", "cream", [9, 11], "last")}
                {menuControl("tuning", 7, {u: 0, v: 0})}
                {rootControl}
                {bugleControl}
                {partialControl}
                {dragControl("drone", {u: 0, v: 4})}
                {droneNoteControl}
                {dronePipesControl}
                {formantControl}
                {dragControl("width", {u: 0, v: 8})}
                {dragControl("volume", {u: 1, v: 8})}
            </div>
        </div>
    )
}
