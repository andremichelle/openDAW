import css from "./TidalEditor.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {Display} from "./Display"

const className = Html.adoptStyleSheet(css, "TidalEditor")

// Tidal's controls area: the curve display and rate, depth, slope, symmetry, offset and channel offset
export default (context: PluginEditorContext): HTMLElement => {
    const {parameters} = context
    const factory = DefaultFactory.of(context)
    return (
        <div className={className}>
            {Display(context)}
            {["rate", "depth", "slope", "symmetry", "offset", "channelOffset"].map(name => factory.knob(parameters.number(name),
                {guide: name === "depth" || name === "slope" ? {} : {snap: {threshold: 0.5}}}))}
        </div>
    )
}
