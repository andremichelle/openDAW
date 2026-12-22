import {createElement} from "@opendaw/lib-jsx"
import {Exec, Optional} from "@opendaw/lib-std"
import {GuideCard} from "@/ui/tour/GuideCard"
import {CardLayout, Rect, Size} from "@/ui/tour/TourPlacement"

type Construct = {
    onClose: Exec
}

export type TutorialCardContent = {
    headline: string
    text: string
    hint: string
    status: string
    closeLabel: string
}

export class TutorialCard {
    readonly #guide: GuideCard
    readonly #text: HTMLElement
    readonly #hint: HTMLElement
    readonly #status: HTMLElement
    readonly #closeLabel: HTMLElement

    constructor({onClose}: Construct) {
        this.#text = <p/>
        this.#hint = <p className="hint"/>
        this.#status = <span/>
        this.#closeLabel = <span/>
        this.#guide = new GuideCard({
            closeTitle: "Close the tutorial, the project stays open", onClose,
            body: [this.#text, this.#hint],
            footer: [this.#status, <button className="next" onclick={onClose}>{this.#closeLabel}</button>]
        })
        this.#guide.ring.classList.add("strong")
    }

    // a modal dialog covers everything but its own popovers
    show(parent: Element, isModal: boolean): void {
        [this.#guide.ring, this.#guide.element].forEach(element => {
            if (isModal) {element.popover = "manual"}
            parent.appendChild(element)
            if (isModal) {element.showPopover()}
        })
    }

    update({headline, text, hint, status, closeLabel}: TutorialCardContent): void {
        this.#guide.headline.textContent = headline
        this.#text.textContent = text
        this.#hint.textContent = hint
        this.#status.textContent = status
        this.#closeLabel.textContent = closeLabel
    }

    measure(): Size {return this.#guide.measure()}

    layout(layout: CardLayout, frame: Optional<Rect>): void {this.#guide.layout(layout, frame)}

    remove(): void {this.#guide.remove()}
}
