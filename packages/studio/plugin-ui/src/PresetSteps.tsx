import css from "./PresetSteps.sass?inline"
import {isDefined, Lifecycle, Option} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"

const className = Html.adoptStyleSheet(css, "PresetSteps")

// The previous and the next of the plugin's presets with the name of the current one between them, hidden without presets
export const PresetSteps = ({lifecycle, presets}: { readonly lifecycle: Lifecycle, readonly presets: PluginEditorContext.Presets }): HTMLElement => {
    const name: HTMLSpanElement = <span/>
    const element: HTMLElement = (
        <div className={className}>
            <button title="Previous preset" onclick={() => presets.step(-1)}>&#9664;</button>
            {name}
            <button title="Next preset" onclick={() => presets.step(1)}>&#9654;</button>
        </div>
    )
    const update = (current: Option<PluginEditorContext.Preset>): void => {
        const preset = current.unwrapOrUndefined()
        name.textContent = isDefined(preset) ? `${preset.name}${preset.changed ? " *" : ""}` : "Preset"
        name.classList.toggle("empty", !isDefined(preset))
        element.classList.toggle("hidden", presets.list().length === 0)
    }
    lifecycle.own(presets.catchupAndSubscribe(update))
    return element
}
