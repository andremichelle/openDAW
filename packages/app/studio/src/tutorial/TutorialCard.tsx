import {createElement} from "@opendaw/lib-jsx"
import {Exec, Optional} from "@opendaw/lib-std"
import {Spinner} from "@/ui/spinner/Spinner"
import {GuideCard} from "@/ui/tour/GuideCard"
import {CardLayout, Rect, Size} from "@/ui/tour/TourPlacement"
import {TutorialNumbers} from "./TutorialNumbers"

type Construct = {
    onClose: Exec
    onNext: Exec
}

export type TutorialCardContent = {
    headline: string
    text: string
    hint: string
    status: string
    closeLabel: string
    // less visible than the steps while the tutorial runs
    isCloseFaint: boolean
    hasNext: boolean
    // shows a spinner in place of the close button
    isBusy: boolean
    // where the community takes the like, empty for none
    likePage: string
}

const withNumbers = (text: string): ReadonlyArray<HTMLElement | string> => TutorialNumbers.split(text)
    .map(({text, isNumber}) => isNumber ? <span className="number">{text}</span> : text)

export class TutorialCard {
    readonly #guide: GuideCard
    readonly #text: HTMLElement
    readonly #hint: HTMLElement
    readonly #like: HTMLElement
    readonly #likeLink: HTMLAnchorElement
    readonly #status: HTMLElement
    readonly #closeLabel: HTMLElement
    readonly #next: HTMLElement
    readonly #close: HTMLButtonElement

    constructor({onClose, onNext}: Construct) {
        this.#text = <p/>
        this.#hint = <p className="hint"/>
        this.#likeLink = <a target="_blank" rel="noopener">Give it a like</a>
        this.#like = <p className="like hidden">Enjoyed this tutorial? {this.#likeLink}</p>
        this.#status = <span/>
        this.#closeLabel = <span/>
        this.#next = <button className="next hidden" tabIndex={-1} onclick={onNext}>Next</button>
        this.#close = (
            <button className="next plain" tabIndex={-1} onclick={onClose} title="Close the tutorial, the project stays open">
                {this.#closeLabel}<Spinner/>
            </button>
        )
        this.#guide = new GuideCard({
            body: [this.#text, this.#hint, this.#like],
            footer: [this.#status, this.#next, this.#close]
        })
        this.#guide.ring.classList.add("strong")
        // a button with the focus would take the Enter of the next value
        this.#guide.element.onmousedown = event => event.preventDefault()
    }

    // a modal dialog covers everything but its own popovers
    show(parent: Element, isModal: boolean): void {
        [this.#guide.ring, this.#guide.element].forEach(element => {
            if (isModal) {element.popover = "manual"}
            parent.appendChild(element)
            if (isModal) {element.showPopover()}
        })
    }

    update({headline, text, hint, status, closeLabel, isCloseFaint, hasNext, isBusy, likePage}: TutorialCardContent): void {
        this.#guide.headline.textContent = headline
        this.#text.textContent = text
        this.#hint.replaceChildren(...withNumbers(hint))
        this.#status.textContent = status
        this.#closeLabel.textContent = closeLabel
        this.#next.classList.toggle("hidden", !hasNext)
        this.#close.classList.toggle("faint", isCloseFaint)
        this.#close.classList.toggle("busy", isBusy)
        this.#close.disabled = isBusy
        this.#likeLink.href = likePage
        this.#like.classList.toggle("hidden", likePage.length === 0)
    }

    measure(): Size {return this.#guide.measure()}

    layout(layout: CardLayout, frame: Optional<Rect>): void {this.#guide.layout(layout, frame)}

    remove(): void {this.#guide.remove()}
}
