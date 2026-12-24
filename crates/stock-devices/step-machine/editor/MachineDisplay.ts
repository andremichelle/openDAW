import {DefaultObservableValue, Lifecycle, Provider, Terminable} from "@opendaw/lib-std"

/** the text of the display: a value for a moment, else what `idle` tells */
export class MachineDisplay {
    static readonly #ValueMillis = 1500

    readonly text: DefaultObservableValue<string>
    readonly #idle: Provider<string>
    #hide: Terminable = Terminable.Empty

    constructor(lifecycle: Lifecycle, idle: Provider<string>) {
        this.text = lifecycle.own(new DefaultObservableValue<string>(""))
        this.#idle = idle
        lifecycle.own(Terminable.create(() => this.#hide.terminate()))
    }

    rest(): void {this.text.setValue(this.#idle())}

    show(text: string): void {
        this.#hide.terminate()
        this.text.setValue(text)
        const id = setTimeout(() => this.rest(), MachineDisplay.#ValueMillis)
        this.#hide = Terminable.create(() => clearTimeout(id))
    }
}
