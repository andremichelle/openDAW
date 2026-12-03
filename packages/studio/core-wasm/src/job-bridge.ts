import {Arrays, EmptyExec, Exec, int, isDefined, MutableObservableOption, Option, Procedure, Terminable} from "@opendaw/lib-std"
import type {WasmProtocol} from "@opendaw/lib-wasm-worker"
import {decodeUtf8} from "./utf8"
import type {BridgeImports} from "./device-linker"

// connects `port` to worker `index` of the plugin realizing `boxType`, rejects with the reason it cannot
export type ConnectJobWorker = (boxType: string, index: int, port: MessagePort) => Promise<void>

export type JobEngine = {
    job_owner(): number
    jobs_take_released(): number
}

const PENDING = -1
const FAILED = -2

type Connection = { readonly name: string, readonly port: MessagePort, broken: boolean }

type Job = {
    readonly owner: number
    readonly output: number
    readonly capacity: number
    readonly connection: Connection
    result: Option<ArrayBuffer>
    failed: boolean
}

// Worker jobs of device plugins: a device hands bytes to one of its plugin's workers and polls once per block. The
// result is copied into the region the device reserved when the poll reports it done, so a device that died never
// has its memory written. The workers answer over ports of their own, the main thread is not in the path.
export class JobBridges implements Terminable {
    readonly #memory: WebAssembly.Memory
    readonly #engine: MutableObservableOption<JobEngine> = new MutableObservableOption()
    readonly #connect: ConnectJobWorker
    readonly #report: Procedure<string>
    readonly #connections: Map<string, Connection> = new Map()
    readonly #jobs: Map<int, Job> = new Map()
    readonly #waiting: Array<Exec> = []
    #ids: int = 0

    constructor(memory: WebAssembly.Memory,
                connect: ConnectJobWorker,
                report: Procedure<string>) {
        this.#memory = memory
        this.#connect = connect
        this.#report = report
    }

    attachEngine(engine: JobEngine): void {this.#engine.wrap(engine)}

    // the imports of the device module realizing `boxType`
    importsFor(boxType: string): BridgeImports {
        return {
            host_job_submit: (worker: number, methodPtr: number, methodLength: number, inputPtr: number,
                              inputLength: number, outputPtr: number, outputCapacity: number): number =>
                this.#submit(boxType, worker >>> 0, methodPtr >>> 0, methodLength >>> 0, inputPtr >>> 0,
                    inputLength >>> 0, outputPtr >>> 0, outputCapacity >>> 0),
            host_job_poll: (job: number): number => this.#poll(job >>> 0)
        }
    }

    // drops the jobs of device instances that died, after each block
    releaseDead(): void {
        if (this.#engine.isEmpty()) {return}
        const engine = this.#engine.unwrap()
        for (let owner = engine.jobs_take_released(); owner !== 0; owner = engine.jobs_take_released()) {
            this.#jobs.forEach((job, id) => {if (job.owner === owner) {this.#jobs.delete(id)}})
        }
        this.#notify()
    }

    get running(): int {
        let count = 0
        this.#jobs.forEach(job => {if (job.result.isEmpty() && !job.failed) {count++}})
        return count
    }

    // resolves when no job is running anymore (finished jobs wait for their poll)
    settled(): Promise<void> {
        if (this.running === 0) {return Promise.resolve()}
        const {promise, resolve} = Promise.withResolvers<void>()
        this.#waiting.push(resolve)
        return promise
    }

    terminate(): void {
        this.#connections.forEach(connection => connection.port.close())
        this.#connections.clear()
        this.#jobs.clear()
        this.#notify()
    }

    #submit(boxType: string, worker: int, methodPtr: number, methodLength: number, inputPtr: number,
            inputLength: number, outputPtr: number, outputCapacity: number): number {
        this.releaseDead()
        const owner = this.#engine.unwrap("engine").job_owner()
        const connection = this.#connection(boxType, worker)
        if (connection.broken) {return 0}
        const method = decodeUtf8(new Uint8Array(this.#memory.buffer, methodPtr, methodLength))
        const input = new Uint8Array(this.#memory.buffer, inputPtr, inputLength).slice().buffer
        const id = ++this.#ids
        this.#jobs.set(id, {owner, output: outputPtr, capacity: outputCapacity, connection, result: Option.None, failed: false})
        const call: WasmProtocol.Call = {type: "call", id, method, input, maxResultBytes: outputCapacity}
        connection.port.postMessage(call, [input])
        return id
    }

    #poll(id: int): number {
        const job = this.#jobs.get(id)
        if (!isDefined(job)) {return FAILED}
        if (job.result.isEmpty() && !job.failed) {return PENDING}
        this.#jobs.delete(id)
        if (job.failed) {return FAILED}
        const result = job.result.unwrap("result")
        if (result.byteLength > job.capacity) {return FAILED}
        new Uint8Array(this.#memory.buffer, job.output, result.byteLength).set(new Uint8Array(result))
        return result.byteLength
    }

    #connection(boxType: string, worker: int): Connection {
        const key = `${boxType}#${worker}`
        const existing = this.#connections.get(key)
        if (isDefined(existing)) {return existing}
        const channel = new MessageChannel()
        const connection: Connection = {name: key, port: channel.port1, broken: false}
        this.#connections.set(key, connection)
        channel.port1.onmessage = (event: MessageEvent<WasmProtocol.FromWorker>) => this.#receive(connection, event.data)
        this.#connect(boxType, worker, channel.port2).then(EmptyExec,
            (reason: unknown) => this.#break(connection, reason instanceof Error ? reason.message : String(reason)))
        return connection
    }

    #receive(connection: Connection, message: WasmProtocol.FromWorker): void {
        if (message.type === "broken") {
            this.#break(connection, message.reason)
            return
        }
        const job = this.#jobs.get(message.id)
        if (!isDefined(job) || job.connection !== connection) {return}
        if (message.type === "result") {
            job.result = Option.wrap(message.output)
        } else {
            job.failed = true
            this.#report(`job ${connection.name} failed: ${message.reason}`)
        }
        this.#notify()
    }

    #break(connection: Connection, reason: string): void {
        connection.broken = true
        this.#report(`worker ${connection.name} is not available: ${reason}`)
        this.#jobs.forEach(job => {if (job.connection === connection) {job.failed = true}})
        this.#notify()
    }

    #notify(): void {
        if (this.#waiting.length === 0 || this.running > 0) {return}
        const waiting = [...this.#waiting]
        Arrays.clear(this.#waiting)
        waiting.forEach(resolve => resolve())
    }
}
