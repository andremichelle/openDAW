import {Arrays, Func, int, isNotNull, Nullable, Provider} from "@opendaw/lib-std"
import {RenderQuantum} from "@opendaw/lib-dsp"

export class QuantumStepper {
    readonly #numberOfChannels: int
    readonly #quantum: Array<Float32Array>

    #read: int = RenderQuantum

    constructor(numberOfChannels: int) {
        this.#numberOfChannels = numberOfChannels
        this.#quantum = Arrays.create(() => new Float32Array(RenderQuantum), numberOfChannels)
    }

    // render fills one quantum and returns how many of its leading frames to drop
    step(numSamples: int, render: Func<Array<Float32Array>, int>): Array<Float32Array> {
        const result = this.#result(numSamples)
        for (let offset = 0; offset < numSamples; offset = this.#copy(result, offset, numSamples)) {
            if (this.#read === RenderQuantum) {this.#read = render(this.#quantum)}
        }
        return result
    }

    // as step, waiting before a quantum for what `pending` returns (a plugin job still running), synchronous without it
    async stepWaiting(numSamples: int, pending: Provider<Nullable<Promise<unknown>>>,
                      render: Func<Array<Float32Array>, int>): Promise<Array<Float32Array>> {
        const result = this.#result(numSamples)
        for (let offset = 0; offset < numSamples; offset = this.#copy(result, offset, numSamples)) {
            if (this.#read === RenderQuantum) {
                const waiting = pending()
                if (isNotNull(waiting)) {await waiting}
                this.#read = render(this.#quantum)
            }
        }
        return result
    }

    clear(): void {this.#read = RenderQuantum}

    #result(numSamples: int): Array<Float32Array> {
        return Arrays.create(() => new Float32Array(numSamples), this.#numberOfChannels)
    }

    // copies what is left of the quantum into result at offset, returns the offset after it
    #copy(result: Array<Float32Array>, offset: int, numSamples: int): int {
        const toCopy = Math.min(numSamples - offset, RenderQuantum - this.#read)
        for (let channel = 0; channel < this.#numberOfChannels; channel++) {
            result[channel].set(this.#quantum[channel].subarray(this.#read, this.#read + toCopy), offset)
        }
        this.#read += toCopy
        return offset + toCopy
    }
}
