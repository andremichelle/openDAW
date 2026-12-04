import {Arrays, int, isDefined, isNull, Nullable, Procedure, Provider, Terminable} from "@opendaw/lib-std"
import {PluginCatalogue} from "@opendaw/studio-adapters"
import type {WasmProtocol} from "@opendaw/lib-wasm-worker"
import type {JobBridges, RequestJobWorker} from "./job-bridge"

// where a loaded plugin package serves worker `index` of the plugin realizing `boxType`, null when none does
export type PluginWorkerUrl = (boxType: string, index: int) => Nullable<string>

// the url of worker `index` of the plugin realizing `boxType`: its package's, else the one beside the engine, null
// when the plugin has none
export const workerModuleUrl = (base: string, boxType: string, index: int,
                                pluginWorkerUrl: PluginWorkerUrl = () => null): Nullable<string> =>
    pluginWorkerUrl(boxType, index) ?? PluginCatalogue.byBoxType(boxType).match({
        none: () => null,
        some: ({workers}) => {
            const file = workers?.[index]
            return isDefined(file) ? `${base}/wasm/plugins/${file}` : null
        }
    })

type Running = { readonly worker: Worker, readonly waiting: Array<Procedure<Nullable<string>>> }

// The workers of device plugins: one per plugin worker, started on first use, its module compiled once. Each engine
// gets a port of its own to it (the realtime engine and an offline render both), the worker confirms every port.
export class JobWorkers implements Terminable {
    readonly #base: string
    readonly #scriptUrl: Nullable<string>
    readonly #pluginWorkerUrl: PluginWorkerUrl
    readonly #modules: Map<string, Promise<WebAssembly.Module>> = new Map()
    readonly #running: Map<string, Running> = new Map()

    constructor(base: string, scriptUrl: Nullable<string>, pluginWorkerUrl: PluginWorkerUrl = () => null) {
        this.#base = base
        this.#scriptUrl = scriptUrl
        this.#pluginWorkerUrl = pluginWorkerUrl
    }

    // a port served by worker `index` of the plugin realizing `boxType`, rejects with the reason there is none
    async open(boxType: string, index: int): Promise<MessagePort> {
        const channel = new MessageChannel()
        await this.connect(boxType, index, channel.port1)
        return channel.port2
    }

    // resolves when the worker serves `port`, rejects with the reason it does not
    async connect(boxType: string, index: int, port: MessagePort): Promise<void> {
        const url = workerModuleUrl(this.#base, boxType, index, this.#pluginWorkerUrl)
        if (isNull(url)) {throw new Error("the plugin has no such worker")}
        if (isNull(this.#scriptUrl)) {throw new Error("the host serves no worker script")}
        const module = await this.#compile(url)
        const running = this.#start(url, this.#scriptUrl)
        const {promise, resolve, reject} = Promise.withResolvers<void>()
        running.waiting.push(failure => isNull(failure) ? resolve() : reject(new Error(failure)))
        const connect: WasmProtocol.Connect = {type: "connect", port, module}
        running.worker.postMessage(connect, [port])
        return promise
    }

    terminate(): void {
        this.#running.forEach(({worker, waiting}) => {
            worker.terminate()
            waiting.forEach(settle => settle("the workers are terminated"))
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
        const running: Running = {worker, waiting: []}
        worker.onmessage = (event: MessageEvent<WasmProtocol.Connected | WasmProtocol.FromWorker>) => {
            if (event.data.type === "connected") {running.waiting.shift()?.(null)}
        }
        // a worker that does not start refuses its waiting ports, the next connect starts it again
        worker.onerror = (event: ErrorEvent) => {
            event.preventDefault()
            worker.terminate()
            this.#running.delete(url)
            const waiting = [...running.waiting]
            Arrays.clear(running.waiting)
            waiting.forEach(settle => settle(`the worker did not start: ${event.message}`))
        }
        this.#running.set(url, running)
        return running
    }
}

const reasonOf = (reason: unknown): string => reason instanceof Error ? reason.message : String(reason)

// answers the requests of bridges in the same scope (a worker can create channels, an audio worklet cannot)
export const answerJobRequests = (workers: JobWorkers, bridges: Provider<JobBridges>): RequestJobWorker =>
    (boxType, index) => workers.open(boxType, index).then(
        port => bridges().connected(boxType, index, port),
        (reason: unknown) => bridges().failed(boxType, index, reasonOf(reason)))
