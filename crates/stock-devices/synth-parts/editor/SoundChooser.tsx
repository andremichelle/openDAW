import css from "./SoundChooser.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import type {SoundPlayer} from "./SoundPlayer"

const className = Html.adoptStyleSheet(css, "SoundChooser")

/** the name of the sound, a menu when touched, with arrows to the ones beside it */
export const SoundChooser = (context: PluginEditorContext, player: SoundPlayer): HTMLElement => {
    const {lifecycle, project} = context
    const factory = DefaultFactory.of(context)
    const text: HTMLElement = <span/>
    const update = () => {text.textContent = player.nameOf(context)}
    const arrow = (sign: string, direction: number): HTMLElement => {
        const element: HTMLElement = <div className="arrow">{sign}</div>
        lifecycle.own(Events.subscribe(element, "click", () => player.step(context, direction)))
        return element
    }
    lifecycle.own(project.subscribeToUpdates(update))
    update()
    return (
        <div className={className}>
            {arrow("‹", -1)}
            <div className="name">{factory.menuButton(text, () => player.menu(context), {colored: false, tinyTriangle: true})}</div>
            {arrow("›", 1)}
        </div>
    )
}
