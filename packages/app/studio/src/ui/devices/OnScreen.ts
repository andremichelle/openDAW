import {Procedure, Terminable, Terminator} from "@opendaw/lib-std"
import {Html} from "@opendaw/lib-dom"

// passes live values on only while the element can be seen
export class OnScreen implements Terminable {
    readonly #terminator: Terminator

    #visible: boolean = true

    constructor() {this.#terminator = new Terminator()}

    observe(element: Element): this {
        this.#terminator.own(Html.watchIntersection(element, entries =>
            entries.forEach(({isIntersecting}) => this.#visible = isIntersecting)))
        return this
    }

    when<T>(procedure: Procedure<T>): Procedure<T> {
        return value => {if (this.#visible) {procedure(value)}}
    }

    terminate(): void {this.#terminator.terminate()}
}
