import css from "./CrusherEditor.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"

const className = Html.adoptStyleSheet(css, "CrusherEditor")

// Crusher's controls area: crush, bits, boost and mix, every second knob a little lower
export default (context: PluginEditorContext): HTMLElement => {
    const {parameters} = context
    const factory = DefaultFactory.of(context)
    return (
        <div className={className}>
            {["crush", "bits", "boost", "mix"].map((name, index) => factory.knob(parameters.number(name), {offset: index % 2 === 1 ? 2.25 : 1.5}))}
        </div>
    )
}
