import css from "./PluginPresetSteps.sass?inline"
import {Lifecycle, Terminable} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import {DeviceSchemaBox} from "@opendaw/lib-box"
import {PluginPresetFiles, Project} from "@opendaw/studio-core"
import {PluginPresetChoice} from "@/ui/plugins/PluginPresetChoice"
import {TextTooltip} from "@/ui/surface/TextTooltip"

const className = Html.adoptStyleSheet(css, "PluginPresetSteps")

// The previous and the next of the presets the plugin brings along, in the device's header beside the preset menu.
// Nothing for a plugin without presets. The one that leads nowhere at an end of the list is disabled
export const PluginPresetSteps = ({lifecycle, project, box}: { lifecycle: Lifecycle, project: Project, box: DeviceSchemaBox }): HTMLElement => {
    const install = (what: string, direction: -1 | 1) => (button: HTMLButtonElement): Terminable => Terminable.many(
        PluginPresetChoice.catchupAndSubscribe(box, () => button.disabled = PluginPresetChoice.next(box, direction).isEmpty()),
        Events.subscribe(button, "click", () => PluginPresetChoice.step(project, box, direction)),
        TextTooltip.simple(button, () => {
            const {left, bottom} = button.getBoundingClientRect()
            const text = PluginPresetChoice.nameOf(box).mapOr(name => `${what} preset (now ${name})`, `${what} preset`)
            return {text, clientX: left, clientY: bottom + 8}
        }))
    return (
        <div className={Html.buildClassList(className, PluginPresetFiles.of(box.name).isEmpty() && "hidden")}>
            <button onInit={button => lifecycle.own(install("Previous", -1)(button))}>
                <svg viewBox="0 0 7 8"><path d="M7 0V8L0 4Z"/></svg>
            </button>
            <button onInit={button => lifecycle.own(install("Next", 1)(button))}>
                <svg viewBox="0 0 7 8"><path d="M0 0V8L7 4Z"/></svg>
            </button>
        </div>
    )
}
