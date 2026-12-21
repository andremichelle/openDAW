import {int, isAbsent, Lazy, Nullable, Terminable, VitalSigns} from "@opendaw/lib-std"

// spins the epoch time into float64[0] while int32[2] is 1 (burns one core), then writes 0 and sleeps (#644, #652)
export class HRClockWorker {
    static readonly Source = `onmessage = (event) => {
const now = new Float64Array(event.data, 0, 1)
const running = new Int32Array(event.data, 8, 1)
while (true) {
Atomics.wait(running, 0, 0)
while (Atomics.load(running, 0) === 1) {now[0] = performance.timeOrigin + performance.now()}
now[0] = 0.0
}}`

    @Lazy
    static get(): HRClockWorker {return new HRClockWorker()}

    readonly sab: SharedArrayBuffer
    readonly #running: Int32Array
    readonly #url: string

    #worker: Nullable<Worker> = null
    #leases: int = 0

    private constructor() {
        this.sab = new SharedArrayBuffer(Float64Array.BYTES_PER_ELEMENT * 2)
        this.#running = new Int32Array(this.sab, Float64Array.BYTES_PER_ELEMENT, 1)
        this.#url = URL.createObjectURL(new Blob([HRClockWorker.Source], {type: "application/javascript"}))
    }

    lease(): Terminable {
        if (navigator.hardwareConcurrency < 4) {return Terminable.Empty}
        if (this.#leases++ === 0) {
            Atomics.store(this.#running, 0, 1)
            if (isAbsent(this.#worker)) {
                this.#worker = new Worker(this.#url)
                this.#worker.postMessage(this.sab)
            } else {
                Atomics.notify(this.#running, 0)
            }
        }
        const lease = new VitalSigns()
        return Terminable.create(() => {
            if (lease.isTerminated) {return}
            lease.terminate()
            if (--this.#leases === 0) {Atomics.store(this.#running, 0, 0)}
        })
    }
}