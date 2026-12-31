import {createElement} from "@opendaw/lib-jsx"
import {Exec, Optional} from "@opendaw/lib-std"
import {CardLayout, Rect, Size} from "./TourPlacement"
import {GuideCard} from "./GuideCard"

type Construct = {
    onClose: Exec
    onNext: Exec
}

export type TourCardContent = {
    headline: string
    text: string
    index: number
    count: number
}

export class TourCard {
    readonly #guide: GuideCard
    readonly #text: HTMLElement
    readonly #counter: HTMLElement
    readonly #nextLabel: HTMLElement
    readonly #nextButton: HTMLButtonElement

    constructor({onClose, onNext}: Construct) {
        this.#text = <p/>
        this.#counter = <span/>
        this.#nextLabel = <span>Next</span>
        this.#nextButton = <button className="next" onclick={onNext}>{this.#nextLabel}<kbd>→</kbd></button>
        this.#guide = new GuideCard({
            close: {title: "Close tour (Esc)", onClose}, body: [this.#text], footer: [this.#counter, this.#nextButton]
        })
    }

    get element(): HTMLElement {return this.#guide.element}
    get ring(): HTMLElement {return this.#guide.ring}

    update({headline, text, index, count}: TourCardContent): void {
        this.#guide.headline.textContent = headline
        this.#text.textContent = text
        this.#counter.textContent = `${index + 1} / ${count}`
        const last = index + 1 === count
        this.#nextLabel.textContent = last ? "Finish" : "Next"
        this.#nextButton.title = last ? "Finish the tour (→ or Enter)" : "Next card (→ or Enter)"
    }

    measure(): Size {return this.#guide.measure()}

    layout(layout: CardLayout, frame: Optional<Rect>): void {
        this.#guide.layout(layout, frame)
        this.#nextButton.focus({preventScroll: true})
    }
}
