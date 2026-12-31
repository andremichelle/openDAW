import css from "./AutotuneEditor.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {AutotuneTuner} from "./AutotuneTuner"

const className = Html.adoptStyleSheet(css, "AutotuneEditor")

export default (context: PluginEditorContext): HTMLElement => {
    const {parameters} = context
    const factory = DefaultFactory.of(context)
    const follow = parameters.boolean("follow")
    return (
        <div className={className}>
            {AutotuneTuner(context)}
            <div className="follow">
                <span>{follow.name}</span>
                {factory.checkbox(follow, {icon: "Checkbox"}, {framed: false, color: "shadow", activeColor: "green", pointer: false})}
            </div>
            <div className="knobs">
                {[
                    "key", "scale", "amount", "retune", "smooth", "humanize",
                    "shift", "formant", "vibratoDepth", "vibratoRate", "harmonyMix", "harmonyInterval"
                ].map(name => factory.knob(parameters.number(name)))}
            </div>
        </div>
    )
}
