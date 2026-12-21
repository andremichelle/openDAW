import {Arrays, Exec, int, isDefined, MutableObservableOption, Option, Procedure, Provider, Terminable, tryCatch} from "@opendaw/lib-std"
import type {WasmProtocol} from "@opendaw/lib-wasm-worker"
import {decodeUtf8} from "./utf8"
import type {BridgeImports} from "./device-linker"

// an audio worklet cannot create a channel, so the main thread creates it and hands over one end
export type RequestJobWorker = (boxType: string, index: int) => void

export type JobEngine = {
    job_owner(): number
    jobs_take_released(): number
}

export const reasonOf = (reason: unknown): string => reason instanceof Error ? reason.message : String(reason)

const PENDING = -1
const FAILED = -2
const JOB_TIME_LIMIT_MS = 60_000 // a job waited on longer fails and breaks its worker, the device does without it

const closePort = (port: MessagePort): void => {
    port.postMessage({type: "close"} satisfies WasmProtocol.Close)
    port.close()
}

// the job imports of a host without plugin workers: every job is refused, a device does the work itself
export const RefusedJobImports: BridgeImports = {
    host_job_submit: (): number => 0,
    host_job_poll: (): number => FAILED
}

type Connection = {
    readonly name: string
    port: Option<MessagePort>
    readonly queue: Array<WasmProtocol.Call>
    broken: boolean
}

type Job = {
    readonly owner: number
    readonly output: number
    readonly capacity: number
    readonly connection: Connection
    result: Option<ArrayBuffer>
    failed: boolean
}

// the result is copied only when the poll reports it done, so a device that died never has its memory written
export class JobBridges implements Terminable {
    readonly #memory: WebAssembly.Memory
    readonly #engine: MutableObservableOption<JobEngine> = new MutableObservableOption()
    readonly #request: RequestJobWorker
    readonly #report: Procedure<string>
    readonly #connections: Map<string, Connection> = new Map()
    readonly #jobs: Map<int, Job> = new Map()
    readonly #waiting: Array<Exec> = []
    #ids: int = 0
    #timeLimit: Option<ReturnType<typeof setTimeout>> = Option.None

    constructor(memory: WebAssembly.Memory,
                request: RequestJobWorker,
                report: Procedure<string>) {
        this.#memory = memory
        this.#request = request
        this.#report = report
    }

    attachEngine(engine: JobEngine): void {this.#engine.wrap(engine)}

    // the imports of the device module realizing `boxType`
    importsFor(boxType: string): BridgeImports {
        return {
            host_job_submit: (worker: number, methodPtr: number, methodLength: number, partsPtr: number,
                              partsCount: number, outputPtr: number, outputCapacity: number): number =>
                this.#guarded(0, () => this.#submit(boxType, worker >>> 0, methodPtr >>> 0, methodLength >>> 0,
                    partsPtr >>> 0, partsCount >>> 0, outputPtr >>> 0, outputCapacity >>> 0)),
            host_job_poll: (job: number): number => this.#guarded(FAILED, () => this.#poll(job >>> 0))
        }
    }

    // the port to worker `index` of the plugin realizing `boxType`, its queued jobs go out now
    connected(boxType: string, index: int, port: MessagePort): void {
        const connection = this.#connections.get(`${boxType}#${index}`)
        if (!isDefined(connection) || connection.broken) {
            closePort(port)
            return
        }
        connection.port = Option.wrap(port)
        port.onmessage = (event: MessageEvent<WasmProtocol.FromWorker>) => this.#receive(connection, event.data)
        const queued = [...connection.queue]
        Arrays.clear(connection.queue)
        queued.forEach(call => port.postMessage(call, [call.input]))
    }

    // worker `index` of the plugin realizing `boxType` is not available
    failed(boxType: string, index: int, reason: string): void {
        const connection = this.#connections.get(`${boxType}#${index}`)
        if (isDefined(connection)) {this.#break(connection, reason)}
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

    // resolves when no job is running anymore (finished jobs wait for their poll), jobs still running after the limit fail
    settled(): Promise<void> {
        if (this.running === 0) {return Promise.resolve()}
        const {promise, resolve} = Promise.withResolvers<void>()
        this.#waiting.push(resolve)
        if (this.#timeLimit.isEmpty() && isDefined(globalThis.setTimeout)) {
            this.#timeLimit = Option.wrap(setTimeout(() => this.#expire(), JOB_TIME_LIMIT_MS))
        }
        return promise
    }

    terminate(): void {
        this.#connections.forEach(connection => connection.port.ifSome(port => closePort(port)))
        this.#connections.clear()
        this.#jobs.clear()
        this.#notify()
    }

    #submit(boxType: string, worker: int, methodPtr: number, methodLength: number, partsPtr: number,
            partsCount: number, outputPtr: number, outputCapacity: number): number {
        this.releaseDead()
        const owner = this.#engine.unwrap("engine").job_owner()
        const connection = this.#connection(boxType, worker)
        if (connection.broken) {return 0}
        const method = decodeUtf8(new Uint8Array(this.#memory.buffer, methodPtr, methodLength))
        const input = this.#join(partsPtr, partsCount)
        const id = ++this.#ids
        this.#jobs.set(id, {owner, output: outputPtr, capacity: outputCapacity, connection, result: Option.None, failed: false})
        const call: WasmProtocol.Call = {type: "call", id, method, input, maxResultBytes: outputCapacity}
        if (connection.port.isEmpty()) {
            connection.queue.push(call)
        } else {
            connection.port.unwrap().postMessage(call, [input])
        }
        return id
    }

    #guarded(refused: number, call: Provider<number>): number {
        const result = tryCatch(call)
        if (result.status === "success") {return result.value}
        this.#report(`worker job refused: ${reasonOf(result.error)}`)
        return refused
    }

    // the input slices (pointer and length pairs) joined into one buffer the worker gets
    #join(partsPtr: number, partsCount: number): ArrayBuffer {
        const parts = new Uint32Array(this.#memory.buffer, partsPtr, partsCount * 2).slice()
        let length = 0
        for (let index = 0; index < partsCount; index++) {length += parts[index * 2 + 1]}
        const joined = new Uint8Array(length)
        let offset = 0
        for (let index = 0; index < partsCount; index++) {
            const partLength = parts[index * 2 + 1]
            joined.set(new Uint8Array(this.#memory.buffer, parts[index * 2], partLength), offset)
            offset += partLength
        }
        return joined.buffer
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
        const connection: Connection = {name: key, port: Option.None, queue: [], broken: false}
        this.#connections.set(key, connection)
        const requested = tryCatch(() => this.#request(boxType, worker))
        if (requested.status === "failure") {this.#break(connection, reasonOf(requested.error))}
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

    #expire(): void {
        this.#timeLimit = Option.None
        const late: Set<Connection> = new Set()
        this.#jobs.forEach(job => {if (job.result.isEmpty() && !job.failed) {late.add(job.connection)}})
        late.forEach(connection => this.#break(connection, `a job took longer than ${JOB_TIME_LIMIT_MS / 1000} s`))
    }

    #break(connection: Connection, reason: string): void {
        connection.broken = true
        Arrays.clear(connection.queue)
        connection.port.ifSome(port => closePort(port))
        connection.port = Option.None
        this.#report(`worker ${connection.name} is not available: ${reason}`)
        this.#jobs.forEach(job => {if (job.connection === connection) {job.failed = true}})
        this.#notify()
    }

    #notify(): void {
        if (this.#waiting.length === 0 || this.running > 0) {return}
        this.#timeLimit.ifSome(timer => clearTimeout(timer))
        this.#timeLimit = Option.None
        const waiting = [...this.#waiting]
        Arrays.clear(this.#waiting)
        waiting.forEach(resolve => resolve())
    }
}
