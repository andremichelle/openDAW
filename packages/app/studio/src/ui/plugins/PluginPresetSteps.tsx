import css from "./PluginPresetSteps.sass?inline"
import {Lifecycle, Terminable} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import {PluginPresetChoice} from "@/ui/plugins/PluginPresetChoice"
import {TextTooltip} from "@/ui/surface/TextTooltip"

const className = Html.adoptStyleSheet(css, "PluginPresetSteps")

type Construct = { lifecycle: Lifecycle } & PluginPresetChoice.Construct

// The previous and the next preset of an installed plugin's device in its header, beside the preset menu: those the user saved
// and those shared with everybody, then those the plugin brings along. Hidden without any. The one that leads nowhere at an end of the list is disabled
export const PluginPresetSteps = ({lifecycle, ...choice}: Construct): HTMLElement => {
    const install = (what: string, direction: -1 | 1) => (button: HTMLButtonElement): Terminable => Terminable.many(
        PluginPresetChoice.catchupAndSubscribe(choice, () => button.disabled = PluginPresetChoice.next(choice, direction).isEmpty()),
        Events.subscribe(button, "click", () => PluginPresetChoice.step(choice, direction)),
        TextTooltip.simple(button, () => {
            const {left, bottom} = button.getBoundingClientRect()
            const text = PluginPresetChoice.nameOf(choice).mapOr(name => `${what} preset (now ${name})`, `${what} preset`)
            return {text, clientX: left, clientY: bottom + 8}
        }))
    return (
        <div className={className} onInit={element => lifecycle.own(PluginPresetChoice.catchupAndSubscribe(choice,
            () => element.classList.toggle("hidden", PluginPresetChoice.isEmpty(choice))))}>
            <button onInit={button => lifecycle.own(install("Previous", -1)(button))}>
                <svg viewBox="0 0 7 8"><path d="M7 0V8L0 4Z"/></svg>
            </button>
            <button onInit={button => lifecycle.own(install("Next", 1)(button))}>
                <svg viewBox="0 0 7 8"><path d="M0 0V8L7 4Z"/></svg>
            </button>
        </div>
    )
}
