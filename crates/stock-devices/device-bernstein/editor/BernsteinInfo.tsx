import css from "./BernsteinInfo.sass?inline"
import {Lifecycle} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"

const className = Html.adoptStyleSheet(css, "BernsteinInfo")

/** a line that says what the control under the finger does */
export class BernsteinInfo {
    readonly element: HTMLElement
    readonly #title: HTMLElement = <b/>
    readonly #text: HTMLElement = <span/>

    constructor() {this.element = <div className={className}>{this.#title}{this.#text}</div>}

    show(title: string, text: string): void {
        this.#title.textContent = title
        this.#text.textContent = text
    }

    /** shows it while a finger or the pointer is on `element` */
    explain(lifecycle: Lifecycle, element: HTMLElement, title: string, text: string): HTMLElement {
        const show = () => this.show(title, text)
        lifecycle.own(Events.subscribe(element, "pointerdown", show, {capture: true}))
        lifecycle.own(Events.subscribe(element, "pointerenter", show))
        return element
    }
}
