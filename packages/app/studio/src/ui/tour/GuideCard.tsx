import css from "./GuideCard.sass?inline"
import ringCss from "./GuideRing.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Exec, isDefined, Optional} from "@opendaw/lib-std"
import {Html} from "@opendaw/lib-dom"
import {IconSymbol} from "@opendaw/studio-enums"
import {Icon} from "@/ui/components/Icon"
import {CardLayout, Rect, Size} from "./TourPlacement"

const className = Html.adoptStyleSheet(css, "GuideCard")
const ringClassName = Html.adoptStyleSheet(ringCss, "GuideRing")

type Construct = {
    // a close button in the header
    close?: { readonly title: string, readonly onClose: Exec }
    body: ReadonlyArray<HTMLElement>
    footer: ReadonlyArray<HTMLElement>
}

export class GuideCard {
    readonly #element: HTMLElement
    readonly #notch: HTMLElement
    readonly #headline: HTMLElement
    readonly #ring: HTMLElement

    constructor({close, body, footer}: Construct) {
        this.#notch = <div className="notch"/>
        this.#headline = <h1/>
        this.#ring = <div className={Html.buildClassList(ringClassName, "hidden")}/>
        this.#element = (
            <div className={className}>
                {this.#notch}
                <header>
                    {this.#headline}
                    {isDefined(close) && (
                        <button className="close" tabIndex={-1} onclick={close.onClose} title={close.title}>
                            <Icon symbol={IconSymbol.Close}/>
                        </button>
                    )}
                </header>
                {body}
                <footer>{footer}</footer>
            </div>
        )
    }

    get element(): HTMLElement {return this.#element}
    get ring(): HTMLElement {return this.#ring}
    get headline(): HTMLElement {return this.#headline}

    measure(): Size {
        this.#element.classList.add("measuring")
        const {width, height} = this.#element.getBoundingClientRect()
        return {width, height}
    }

    layout({x, y, side, notch}: CardLayout, frame: Optional<Rect>): void {
        this.#element.style.transform = `translate(${x}px, ${y}px)`
        if (isDefined(frame)) {
            this.#ring.style.transform = `translate(${frame.x}px, ${frame.y}px)`
            this.#ring.style.width = `${frame.width}px`
            this.#ring.style.height = `${frame.height}px`
            this.#ring.classList.remove("hidden")
        } else {
            this.#ring.classList.add("hidden")
        }
        if (isDefined(side)) {
            this.#element.setAttribute("data-side", side)
            const vertical = side === "above" || side === "below"
            this.#notch.style.left = vertical ? `${notch}px` : ""
            this.#notch.style.top = vertical ? "" : `${notch}px`
            this.#notch.classList.remove("hidden")
        } else {
            this.#element.removeAttribute("data-side")
            this.#notch.classList.add("hidden")
        }
        this.#element.classList.remove("measuring")
    }

    remove(): void {
        this.#element.remove()
        this.#ring.remove()
    }
}
