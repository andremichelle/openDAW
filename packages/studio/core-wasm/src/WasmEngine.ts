// Main-thread API of the WASM engine: `install` takes the host-served URLs (the prebuilt worklet module,
// the prebuilt offline render worker, and the base serving the wasm binaries — all shipped in this
// package's dist), registers the EngineVariant provider the studio-core EngineWorklet consults at
// construction, and wires the offline render variant. `ensureReady` compiles the modules + registers the
// processor module once. The WASM engine is the DEFAULT; localStorage only records an explicit opt-out.
// Every engine (re)boot re-reads it, so the existing restart machinery swaps engines without a page reload.
import {isDefined, isNull, MutableObservableOption, Nullable, Terminable, Terminator, VitalSigns} from "@opendaw/lib-std"
import {Communicator, Messenger, Promises} from "@opendaw/lib-runtime"
import {BoxSchema, PointerTypes, SchemaEncoding, SchemaRegistry, Synchronization, SyncSource, UpdateTask} from "@opendaw/lib-box"
import {BoxIO} from "@opendaw/studio-boxes"
import {AudioTransposer, EngineVariant, EngineWorkletVariant, OfflineEngineRenderer, PluginLoader, PluginPackages, Project, SampleLoadEvent} from "@opendaw/studio-core"
import {
    compileDeviceModule,
    EngineModules,
    ExtraDevice,
    fetchBytes,
    fetchDeviceModule,
    loadEngineModules,
    pluginModuleAt
} from "./engine-modules"
import {serializeUpdateTasks} from "./sync/serialize-update-tasks"
import {EncodedBoxSchema, isPlaceholderSchema} from "./device-linker"
import {WorkletProbe} from "./WorkletProbe"
import {JobLifetime, JobWorkers} from "./job-workers"
import {reasonOf} from "./job-bridge"
import {createSyncLoopback} from "./sync/loopback"
import {UpdateHistory} from "./sync/update-history"
import {
    WASM_DEVICE_CHANNEL,
    WASM_ENGINE_PROCESSOR_NAME,
    WASM_SYNC_CHANNEL,
    WASM_WORKER_CHANNEL,
    WasmDeviceProtocol,
    WasmEngineAttachment,
    WasmSyncProtocol,
    WasmWorkerProtocol
} from "./protocol"
export type WasmEngineUrls = {
    // The prebuilt realtime worklet module (this package's dist/wasm-processor.js), served by the host.
    processorUrl: string
    // The prebuilt offline render worker (dist/wasm-offline-worker.js), served by the host.
    offlineWorkerUrl: string
    // Base URL serving the binaries (dist/wasm/*): `${wasmUrl}/wasm/engine.wasm` + `${wasmUrl}/wasm/plugins/*.wasm`.
    wasmUrl: string
    // Device modules the host ships itself (not part of this package), for the realtime and the offline engine.
    extraDevices?: ReadonlyArray<ExtraDevice>
    // The worker script of @opendaw/lib-wasm-worker (its worker.js) served by the host, it runs the plugin workers.
    jobWorkerUrl?: string
}

export namespace WasmEngine {
    const modules = new MutableObservableOption<EngineModules>()
    const config = new MutableObservableOption<WasmEngineUrls>()
    const history = new UpdateHistory()
    const jobWorkers = new MutableObservableOption<JobWorkers>()
    // the DSP modules of the loaded plugins by box type, the engine's device requests are answered from here
    const pluginModules: Map<string, ArrayBuffer> = new Map()
    // every device module compiled once, a module that is missing or failed is looked up again
    const compiledModules: Map<string, Promise<Nullable<WebAssembly.Module>>> = new Map()

    // The last update ops sent to the realtime engine (box types and field keys, no values), for trap reports.
    export const recentUpdates = (): ReadonlyArray<string> => history.entries()

    // Whether the wasm modules are compiled and the processor is registered (i.e. `ensureReady` succeeded).
    export const isReady = (): boolean => modules.nonEmpty()

    // Compile the wasm modules + register the processor module (both once). Returns false when the engine
    // artifacts are unavailable (e.g. a deploy without them). There is no other engine to fall back to, so a
    // caller that gets false has no working engine and must say so rather than carry on.
    export const ensureReady = async (context: BaseAudioContext): Promise<boolean> => {
        if (modules.nonEmpty()) {return true}
        const {processorUrl, wasmUrl, extraDevices} = config.unwrap("WasmEngine.install must run before ensureReady")
        const {status, value, error} = await Promises.tryCatch((async () => {
            await context.audioWorklet.addModule(processorUrl)
            return loadEngineModules(wasmUrl, extraDevices)
        })())
        if (status === "rejected") {
            console.warn("WASM engine unavailable:", error)
            return false
        }
        modules.wrap(value)
        return true
    }

    // Logs which step of a worklet start fails on this machine, for the report after a failed engine start.
    export const probe = async (context: BaseAudioContext): Promise<WorkletProbe.Verdict> => {
        if (modules.isEmpty()) {
            console.warn("[WorkletProbe] engine modules not loaded")
            return "unknown"
        }
        const {engineModule, deviceModules} = modules.unwrap()
        return WorkletProbe.run(context, engineModule, deviceModules)
    }

    export const install = (urls: WasmEngineUrls): void => {
        config.wrap(urls)
        const jobWorkerUrl = isDefined(urls.jobWorkerUrl) ? new URL(urls.jobWorkerUrl, location.href).href : null
        jobWorkers.wrap(new JobWorkers(jobWorkerUrl, PluginPackages.workerUrl))
        PluginLoader.addStep(async ({manifest: {boxType, module}, url}) => {
            pluginModules.set(boxType, await fetchBytes(url(module)))
            compiledModules.delete(boxType)
        })
        // The OFFLINE render path (mixdown/stems/freeze/benchmarks): the worker self-loads the wasm
        // artifacts from `wasmUrl`, so no preloading is needed here.
        OfflineEngineRenderer.install(urls.offlineWorkerUrl,
            {wasmUrl: urls.wasmUrl, extraDevices: urls.extraDevices ?? [], jobWorkerUrl})
        AudioTransposer.install(`${urls.wasmUrl}/wasm/stretch_wasm.wasm`)
        EngineVariant.install((): EngineWorkletVariant => {
            const {engineModule, deviceModules, deviceBoxTypes, composites, effectComposites} =
                modules.unwrap("WasmEngine.ensureReady must succeed before an engine boots")
            const attachment: WasmEngineAttachment =
                {engineModule, deviceModules, deviceBoxTypes, composites, effectComposites}
            return {
                processorName: WASM_ENGINE_PROCESSOR_NAME,
                attachment,
                connectSync: (messenger: Messenger, project: Project): Terminable => connectSync(messenger, project),
                recordSampleLoad: (event: SampleLoadEvent): void => history.recordSample(event)
                // No connectFrozenAudio: the memory is worklet-owned (non-shared), so frozen PCM travels
                // through the `setFrozenAudio` engine command and is copied worklet-side.
            }
        })
    }

    const fetchDevice = (boxType: string): Promise<Nullable<WebAssembly.Module>> => {
        const cached = compiledModules.get(boxType)
        if (isDefined(cached)) {return cached}
        const {wasmUrl, extraDevices} = config.unwrap("WasmEngine.install must run before an engine boots")
        const served = pluginModuleAt(PluginPackages.moduleUrl)
        const compiled = compileDeviceModule(fetchDeviceModule(wasmUrl, boxType, extraDevices, plugin => {
            const loaded = pluginModules.get(plugin)
            return isDefined(loaded) ? Promise.resolve(loaded) : served(plugin)
        }))
        const evict = (): void => {if (compiledModules.get(boxType) === compiled) {compiledModules.delete(boxType)}}
        compiledModules.set(boxType, compiled)
        compiled.then(module => {if (isNull(module)) {evict()}}, evict)
        return compiled
    }

    // SyncSource (unchanged) -> SYNCHRONOUS loopback -> serialize at emission time (the source graph's
    // schema AND state — a MessageChannel hop would let a later transaction delete boxes before the batch
    // resolves its primitive codecs) -> transaction bytes to the worklet's apply_updates. The `true` flag
    // makes SyncSource open with a full dump of the graph, which is how the engine receives the project.
    // A throttled checksum round-trip follows the batches on the same ordered channel: the worklet compares
    // the source checksum against the engine's rolling checksum and escalates a divergence.
    const CHECKSUM_INTERVAL_MS = 1_000
    const connectSync = (messenger: Messenger, project: Project): Terminable => {
        const ports: JobLifetime = {owner: new Terminator(), vitals: new VitalSigns()}
        const devices = Communicator.executor<WasmDeviceProtocol>(messenger.channel(WASM_DEVICE_CHANNEL), {
            fetchDevice,
            requestWorker: (boxType: string, index: number): void => {
                jobWorkers.unwrap("WasmEngine.install").open(boxType, index,
                    reason => workers.workerFailed(boxType, index, reason), ports).then(
                    port => workers.workerConnected(boxType, index, port),
                    (reason: unknown) => workers.workerFailed(boxType, index, reasonOf(reason)))
            }
        })
        const workers = Communicator.sender<WasmWorkerProtocol>(messenger.channel(WASM_WORKER_CHANNEL),
            dispatcher => new class implements WasmWorkerProtocol {
                workerConnected(boxType: string, index: number, port: MessagePort): void {
                    dispatcher.dispatchAndForget(this.workerConnected, boxType, index, port)
                }
                workerFailed(boxType: string, index: number, reason: string): void {
                    dispatcher.dispatchAndForget(this.workerFailed, boxType, index, reason)
                }
            })
        const sender = Communicator.sender<WasmSyncProtocol>(messenger.channel(WASM_SYNC_CHANNEL),
            dispatcher => new class implements WasmSyncProtocol {
                applyUpdates(bytes: ArrayBuffer): void {
                    dispatcher.dispatchAndForget(this.applyUpdates, Communicator.makeTransferable(bytes))
                }
                checksum(bytes: Int8Array): Promise<void> {
                    return dispatcher.dispatchAndReturn(this.checksum, bytes)
                }
                registerSchemas(schemas: ReadonlyArray<EncodedBoxSchema>): void {
                    dispatcher.dispatchAndForget(this.registerSchemas, schemas)
                }
            })
        // every box schema reaches the engine before the first box of its type
        const encode = (schema: BoxSchema<PointerTypes>): EncodedBoxSchema =>
            ({bytes: new Uint8Array(SchemaEncoding.encode(schema)).slice().buffer, placeholder: isPlaceholderSchema(schema)})
        sender.registerSchemas(SchemaRegistry.engineSchemas().map(encode))
        const schemas = SchemaRegistry.subscribe(schema => sender.registerSchemas([encode(schema)]))
        const throttle = {next: 0}
        history.reset()
        const verifyChecksum = (): void => {
            const now = performance.now()
            if (now < throttle.next) {return}
            throttle.next = now + CHECKSUM_INTERVAL_MS
            sender.checksum(project.boxGraph.checksum())
                .catch(reason => console.warn("wasm engine checksum verification failed:", reason))
        }
        const target: Synchronization<BoxIO.TypeMap> = {
            sendUpdates: (tasks: ReadonlyArray<UpdateTask<BoxIO.TypeMap>>): void => {
                history.record(tasks)
                sender.applyUpdates(serializeUpdateTasks(tasks))
                verifyChecksum()
            },
            checksum: (value: Int8Array): Promise<void> => sender.checksum(value)
        }
        const loopback = createSyncLoopback()
        const executor = Communicator.executor<Synchronization<BoxIO.TypeMap>>(loopback.target, target)
        const syncSource = new SyncSource<BoxIO.TypeMap>(project.boxGraph, loopback.source, true)
        return {
            terminate: () => {
                syncSource.terminate()
                executor.terminate()
                loopback.terminate()
                devices.terminate()
                schemas.terminate()
                ports.vitals.terminate()
                ports.owner.terminate()
            }
        }
    }
}
