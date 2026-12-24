import {DefaultObservableValue, Lifecycle, ObservableValue} from "@opendaw/lib-std"

/** The FUNC button: a tap counts for the next key or button, held down it counts for all of them until it is let go. */
export class MachineShift {
    readonly #active: DefaultObservableValue<boolean>
    #held: boolean = false
    #used: boolean = false

    constructor(lifecycle: Lifecycle) {this.#active = lifecycle.own(new DefaultObservableValue<boolean>(false))}

    get active(): ObservableValue<boolean> {return this.#active}

    press(): void {
        this.#active.setValue(!this.#active.getValue())
        this.#held = this.#active.getValue()
        this.#used = false
    }

    release(): void {
        if (this.#held && this.#used) {this.#active.setValue(false)}
        this.#held = false
    }

    /** whether the key or button pressed now means its second function */
    take(): boolean {
        const active = this.#active.getValue()
        if (this.#held) {this.#used = true} else {this.#active.setValue(false)}
        return active
    }
}
