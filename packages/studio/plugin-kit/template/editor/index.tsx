import css from "./Editor.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"

const className = Html.adoptStyleSheet(css, "__KEY__Editor")

export default (context: PluginEditorContext): HTMLElement => {
    const factory = DefaultFactory.of(context)
    const gain = context.parameters.number("gain")
    return (
        <div className={className}>
            <div className="gain">{factory.knob(gain)}</div>
        </div>
    )
}
