import css from "./HelpDialog.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"

const className = Html.adoptStyleSheet(css, "StepMachineHelp")

/** a key opening the plain words for every label of a machine */
export namespace HelpDialog {
    export type Entries = ReadonlyArray<readonly [term: string, meaning: string]>

    export const button = (context: PluginEditorContext, headline: string, entries: Entries): HTMLElement =>
        DefaultFactory.of(context).button("?", () => context.ui.dialog({
            headline, icon: "Help", growWidth: true, buttons: [{text: "Ok", primary: true, action: close => close()}]
        }, () => (
            <div className={className}>
                {entries.flatMap(([term, meaning]): ReadonlyArray<HTMLElement> => [
                    <div className="term">{term}</div>, <div>{meaning}</div>
                ])}
            </div>
        )), {framed: true, color: "green", tooltip: "Was macht was?"})
}
