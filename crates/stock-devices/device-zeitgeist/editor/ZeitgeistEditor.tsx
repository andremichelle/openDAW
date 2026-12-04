import css from "./ZeitgeistEditor.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"

const className = Html.adoptStyleSheet(css, "ZeitgeistEditor")

// Zeitgeist's controls area: the studio's editor of the groove it plays
export default ({fields, ui}: PluginEditorContext): HTMLElement => (
    <div className={className}>{ui.grooveEditor(fields.pointer("groove"))}</div>
)
