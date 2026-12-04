import css from "./ReverbEditor.sass?inline"
import {ValueGuide, ValueMapping} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"

const className = Html.adoptStyleSheet(css, "ReverbEditor")

// dragging dry and wet snaps to the common levels
const CommonDecibel: ValueGuide.Options = {snap: {threshold: [-12, -9, -6, -3].map(db => ValueMapping.DefaultDecibel.x(db)), snapLength: 12}}

// Reverb's controls area: room size, pre-delay, damping, dry and wet
export default ({parameters, ui}: PluginEditorContext): HTMLElement => (
    <div className={className}>
        {ui.knob(parameters.number("decay"))}
        <div/>
        {ui.knob(parameters.number("preDelay"))}
        {ui.knob(parameters.number("damp"))}
        {ui.knob(parameters.number("dry"), {guide: CommonDecibel})}
        {ui.knob(parameters.number("wet"), {guide: CommonDecibel})}
    </div>
)
