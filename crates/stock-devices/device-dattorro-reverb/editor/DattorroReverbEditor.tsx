import css from "./DattorroReverbEditor.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {ControlGroup} from "./ControlGroup"
import {Display} from "./Display"

const className = Html.adoptStyleSheet(css, "DattorroReverbEditor")

// Dattorro Reverb's controls area: the display, six knobs and the diffusion and excursion groups
export default (context: PluginEditorContext): HTMLElement => {
    const {parameters} = context
    const factory = DefaultFactory.of(context)
    const parameter = (name: string) => parameters.number(name)
    return (
        <div className={className}>
            {["preDelay", "decay", "damping", "bandwidth", "dry", "wet"].map(name => factory.knob(parameter(name)))}
            {Display(context)}
            {ControlGroup(context, "Input Diffusion", "blue", [parameter("inputDiffusion1"), parameter("inputDiffusion2")])}
            {ControlGroup(context, "Decay Diffusion", "green", [parameter("decayDiffusion1"), parameter("decayDiffusion2")])}
            {ControlGroup(context, "Excursion", "purple", [parameter("excursionRate"), parameter("excursionDepth")])}
        </div>
    )
}
