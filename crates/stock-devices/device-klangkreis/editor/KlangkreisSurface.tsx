import css from "./KlangkreisSurface.sass?inline"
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
import {KlangkreisVoiceKnobs} from "./KlangkreisVoiceKnobs"

const className = Html.adoptStyleSheet(css, "KlangkreisSurface")

/** the whole lake with its knobs at the shore */
export namespace KlangkreisSurface {
    export const create = (context: PluginEditorContext): HTMLElement => {
        const {parameters} = context
        const factory = DefaultFactory.of(context)
        const machine = new KlangkreisMachine(context)
        return (
            <div className={className} data-multi-touch>
                <div className="name">
                    <span className="title">klangkreis</span>
                    {factory.menuButton(<span>Stimmungen</span>, () => KlangkreisActions.moods(context), {color: "blue", tinyTriangle: true})}
                    {factory.menuButton(<span>Frequenzen</span>, () => KlangkreisActions.frequencies(context, machine), {color: "blue", tinyTriangle: true})}
                    {factory.button("Stille", () => machine.hush(), {framed: true, color: "orange"})}
                    {HelpDialog.button(context, "Klangkreis", KlangkreisHelp)}
                </div>
                <div className="lake">{KlangkreisLake(context, machine)}</div>
                <div className="shore">
                    <div className="knobs">
                        {KlangkreisKnobs.All.map(([path, label]) => factory.knob(parameters.number(path), {label}))}
                    </div>
                    {KlangkreisVoiceKnobs(context, machine)}
                </div>
            </div>
        )
    }
}
