import css from "./ReverbEditor.sass?inline"
import {ValueGuide, ValueMapping} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"

const className = Html.adoptStyleSheet(css, "ReverbEditor")

// dragging dry and wet snaps to the common levels
const CommonDecibel: ValueGuide.Options = {snap: {threshold: [-12, -9, -6, -3].map(db => ValueMapping.DefaultDecibel.x(db)), snapLength: 12}}

// Reverb's controls area: room size, pre-delay, damping, dry and wet
export default (context: PluginEditorContext): HTMLElement => {
    const {parameters} = context
    const factory = DefaultFactory.of(context)
    return (
        <div className={className}>
            {factory.knob(parameters.number("decay"))}
            <div/>
            {factory.knob(parameters.number("preDelay"))}
            {factory.knob(parameters.number("damp"))}
            {factory.knob(parameters.number("dry"), {guide: CommonDecibel})}
            {factory.knob(parameters.number("wet"), {guide: CommonDecibel})}
        </div>
    )
}
