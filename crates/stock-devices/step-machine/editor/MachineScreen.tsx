import css from "./MachineScreen.sass?inline"
import {isDefined, Lifecycle, ObservableValue, Optional} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {AnimationFrame, Events, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"

const className = Html.adoptStyleSheet(css, "MachineScreen")

/** what a control does in plain words, by the path of its parameter */
export type MachineHints = (path: string) => Optional<string>

/** the text of the display, while a finger is on a control it says what that does */
export class MachineScreen {
    static readonly #Rest = 1500

    readonly element: HTMLElement
    readonly #hints: MachineHints
    readonly #hint: HTMLElement = <div className="hint"/>
    #held: boolean = false
    #ends: number = 0

    constructor({lifecycle}: PluginEditorContext, text: ObservableValue<string>, hints: MachineHints) {
        const shown: HTMLElement = <span className="text"/>
        this.element = <div className={className}>{shown}{this.#hint}</div>
        this.#hints = hints
        lifecycle.ownAll(
            text.catchupAndSubscribe(owner => {shown.textContent = owner.getValue()}),
            // it stays a moment to be read
            AnimationFrame.add(() => {
                if (this.#held || this.#ends === 0 || performance.now() < this.#ends) {return}
                this.#ends = 0
                this.element.classList.remove("explains")
            })
        )
    }

    explain(lifecycle: Lifecycle, path: string, control: HTMLElement): HTMLElement {
        const hint = this.#hints(path)
        if (!isDefined(hint)) {return control}
        const rest = () => {
            if (!this.#held) {return}
            this.#held = false
            this.#ends = performance.now() + MachineScreen.#Rest
        }
        lifecycle.ownAll(
            Events.subscribe(control, "pointerdown", () => {
                this.#held = true
                this.#hint.textContent = hint
                this.element.classList.add("explains")
            }, {capture: true}),
            Events.subscribe(window, "pointerup", rest, {capture: true}),
            Events.subscribe(window, "pointercancel", rest, {capture: true})
        )
        return control
    }
}
