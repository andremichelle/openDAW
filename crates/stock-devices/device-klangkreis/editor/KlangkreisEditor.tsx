import css from "./KlangkreisEditor.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {HelpDialog} from "../../step-machine/editor/HelpDialog"
import {KlangkreisActions} from "./KlangkreisActions"
import {KlangkreisHelp} from "./KlangkreisHelp"
import {KlangkreisKnobs} from "./KlangkreisKnobs"
import {KlangkreisLake} from "./KlangkreisLake"
import {KlangkreisMachine} from "./KlangkreisMachine"
import {KlangkreisSurface} from "./KlangkreisSurface"

const className = Html.adoptStyleSheet(css, "KlangkreisEditor")

// the device: a small lake beside its knobs, the window shows it large
export default (context: PluginEditorContext): HTMLElement => {
    const {parameters, ui} = context
    const factory = DefaultFactory.of(context)
    const machine = new KlangkreisMachine(context)
    const moods = () => KlangkreisActions.moods(context)
    const frequencies = () => KlangkreisActions.frequencies(context, machine)
    ui.deviceMenu(() => [
        {label: "Stimmungen", separatorBefore: true, children: moods}, {label: "Frequenzen", children: frequencies}
    ], {last: true})
    return (
        <div className={className} data-multi-touch>
            <div className="lake">{KlangkreisLake(context, machine)}</div>
            <div className="shore">
                <div className="knobs">
                    {KlangkreisKnobs.All.map(([path, label]) => factory.knob(parameters.number(path), {label}))}
                </div>
                <div className="actions">
                    {factory.menuButton(<span>Stimmungen</span>, moods, {color: "blue", tinyTriangle: true})}
                    {factory.menuButton(<span>Frequenzen</span>, frequencies, {color: "blue", tinyTriangle: true})}
                    {factory.button("Stille", () => machine.hush(), {framed: true, color: "orange"})}
                    {HelpDialog.button(context, "Klangkreis", KlangkreisHelp)}
                    {factory.button("Open Machine", () => ui.window({title: "Klangkreis", icon: "Bell", width: 1040, height: 690},
                        windowed => KlangkreisSurface.create(windowed)), {framed: true, color: "orange"})}
                </div>
            </div>
        </div>
    )
}
