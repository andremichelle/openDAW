import {Arrays, int, isDefined, isNull, Nullable, Procedure, Provider, Terminable, Terminator, VitalSigns} from "@opendaw/lib-std"
import type {WasmProtocol} from "@opendaw/lib-wasm-worker"
import type {JobBridges, RequestJobWorker} from "./job-bridge"
import {reasonOf} from "./job-bridge"

// where a loaded plugin package serves worker `index` of the plugin realizing `boxType`, null when none does
export type PluginWorkerUrl = (boxType: string, index: int) => Nullable<string>

// what a served port belongs to: `owner` releases it, `vitals` tells that it ended before the worker answered
export type JobLifetime = { readonly owner: Terminator, readonly vitals: VitalSigns }

type Waiting = { readonly settle: Procedure<Nullable<string>>, readonly broken: Procedure<string>, readonly lifetime: JobLifetime }

// `served` are told when the worker dies after it served their ports
type Running = { readonly worker: Worker, readonly waiting: Array<Waiting>, readonly served: Array<Procedure<string>> }

// each engine gets a port of its own to a worker, the worker confirms every port
export class JobWorkers implements Terminable {
    readonly #scriptUrl: Nullable<string>
    readonly #pluginWorkerUrl: PluginWorkerUrl
    readonly #modules: Map<string, Promise<WebAssembly.Module>> = new Map()
    readonly #running: Map<string, Running> = new Map()

    constructor(scriptUrl: Nullable<string>, pluginWorkerUrl: PluginWorkerUrl) {
        this.#scriptUrl = scriptUrl
        this.#pluginWorkerUrl = pluginWorkerUrl
    }

    // a port served by worker `index` of the plugin realizing `boxType`, rejects with the reason there is none
    async open(boxType: string, index: int, broken: Procedure<string>, lifetime: JobLifetime): Promise<MessagePort> {
        const channel = new MessageChannel()
        await this.connect(boxType, index, channel.port1, broken, lifetime).catch(reason => {
            channel.port2.close()
            return Promise.reject(reason)
        })
        return channel.port2
    }

    // resolves when the worker serves `port`, rejects with the reason it does not, `broken` when it dies before `lifetime` ends
    async connect(boxType: string, index: int, port: MessagePort, broken: Procedure<string>, lifetime: JobLifetime): Promise<void> {
        const url = this.#pluginWorkerUrl(boxType, index)
        if (isNull(url)) {throw new Error("the plugin has no such worker")}
        if (isNull(this.#scriptUrl)) {throw new Error("the host serves no worker script")}
        const module = await this.#compile(url)
        const running = this.#start(url, this.#scriptUrl)
        const {promise, resolve, reject} = Promise.withResolvers<void>()
        running.waiting.push({settle: failure => isNull(failure) ? resolve() : reject(new Error(failure)), broken, lifetime})
        const connect: WasmProtocol.Connect = {type: "connect", port, module}
        running.worker.postMessage(connect, [port])
        return promise
    }

    terminate(): void {
        this.#running.forEach(({worker, waiting}) => {
            worker.terminate()
            waiting.forEach(({settle}) => settle("the workers are terminated"))
        })
        this.#running.clear()
    }

    #compile(url: string): Promise<WebAssembly.Module> {
        const existing = this.#modules.get(url)
        if (isDefined(existing)) {return existing}
        const compiled = fetch(url)
            .then(response => response.ok ? response.arrayBuffer() : Promise.reject(new Error(`${url}: ${response.status}`)))
            .then(bytes => WebAssembly.compile(bytes))
        compiled.catch(() => this.#modules.delete(url))
        this.#modules.set(url, compiled)
        return compiled
    }

    #start(url: string, scriptUrl: string): Running {
        const existing = this.#running.get(url)
        if (isDefined(existing)) {return existing}
        const worker = new Worker(scriptUrl, {type: "module", name: url.substring(url.lastIndexOf("/") + 1)})
        const running: Running = {worker, waiting: [], served: []}
        worker.onmessage = (event: MessageEvent<WasmProtocol.Connected | WasmProtocol.FromWorker>) => {
            if (event.data.type !== "connected") {return}
            const connected = running.waiting.shift()
            if (!isDefined(connected)) {return}
            const {broken, lifetime: {owner, vitals}, settle} = connected
            if (vitals.isTerminated) {return settle("the connection ended before the worker answered")}
            running.served.push(broken)
            owner.own(Terminable.create(() => Arrays.removeIf(running.served, served => served === broken)))
            settle(null)
        }
        // a failed worker refuses its waiting ports and breaks the ones it served, the next connect starts it again
        worker.onerror = (event: ErrorEvent) => {
            event.preventDefault()
            worker.terminate()
            this.#running.delete(url)
            const waiting = [...running.waiting]
            const served = [...running.served]
            Arrays.clear(running.waiting)
            Arrays.clear(running.served)
            waiting.forEach(({settle}) => settle(`the worker did not start: ${event.message}`))
            served.forEach(broken => broken(`the worker failed: ${event.message}`))
        }
        this.#running.set(url, running)
        return running
    }
}

// answers the requests of bridges in the same scope (a worker can create channels, an audio worklet cannot)
export const answerJobRequests = (workers: JobWorkers, bridges: Provider<JobBridges>, lifetime: JobLifetime): RequestJobWorker =>
    (boxType, index) => workers.open(boxType, index, reason => bridges().failed(boxType, index, reason), lifetime).then(
        port => bridges().connected(boxType, index, port),
        (reason: unknown) => bridges().failed(boxType, index, reasonOf(reason)))
