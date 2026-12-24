import css from "./BernsteinChooser.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {BernsteinPlayer} from "./BernsteinPlayer"

const className = Html.adoptStyleSheet(css, "BernsteinChooser")

/** the name of the sound, a menu when touched, with arrows to the ones beside it */
export const BernsteinChooser = (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, project} = context
    const factory = DefaultFactory.of(context)
    const text: HTMLElement = <span/>
    const update = () => {text.textContent = BernsteinPlayer.nameOf(context)}
    const arrow = (sign: string, direction: number): HTMLElement => {
        const element: HTMLElement = <div className="arrow">{sign}</div>
        lifecycle.own(Events.subscribe(element, "click", () => BernsteinPlayer.step(context, direction)))
        return element
    }
    lifecycle.own(project.subscribeToUpdates(update))
    update()
    return (
        <div className={className}>
            {arrow("‹", -1)}
            <div className="name">{factory.menuButton(text, () => BernsteinPlayer.menu(context), {colored: false, tinyTriangle: true})}</div>
            {arrow("›", 1)}
        </div>
    )
}
