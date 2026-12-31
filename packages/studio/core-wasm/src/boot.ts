// the engine boot and resource loads of the realtime worklet and the offline render worker
import {EmptyProcedure, Func, isDefined, isNull, Nullable, Procedure, Provider, tryCatch, UUID} from "@opendaw/lib-std"
import {PcmData} from "@opendaw/lib-dsp"
import {LiveStreamBroadcaster} from "@opendaw/lib-fusion"
import {EngineToClient} from "@opendaw/studio-adapters"
import {EngineExports, isEngineExports, readPanicMessage, withUnsignedPointers} from "./engine-exports"
import {CompositeSpec, EffectCompositeSpec, NAM_BRIDGE_DEVICES, SCRIPT_BRIDGE_DEVICES, WCLAP_BRIDGE_DEVICES} from "./engine-modules"
import {BridgeImports, linkDevice, registerComposite, registerEffectComposite, writeName} from "./device-linker"
import {ScriptBridges} from "./script-bridge"
import {NamBridges} from "./nam-bridge"
import {JobBridges, reasonOf} from "./job-bridge"
import {WclapBridges} from "./wclap/wclap-bridge"
import {describeSoundfont, soundfontByteLength, writeSoundfont} from "./soundfont-simplify"
import {decodeUtf8} from "./utf8"

export const ENGINE_TABLE_RESERVE = 512 // shared table slots reserved for the engine's own functions (it needs ~343)

export type WasmEngineModules = {
    engineModule: WebAssembly.Module
    deviceModules: ReadonlyArray<WebAssembly.Module>
    deviceBoxTypes: ReadonlyArray<string>
    composites: ReadonlyArray<CompositeSpec>
    effectComposites: ReadonlyArray<EffectCompositeSpec>
}

// a trap is an anonymous RuntimeError, the engine's panic handler left the real message behind
export const describeEngineTrap = (engine: EngineExports, memory: WebAssembly.Memory, error: unknown,
                                   log: Procedure<string>): unknown => {
    const stack = error instanceof Error ? error.stack ?? "no stack" : "no stack"
    log(`engine trap: memory ${(memory.buffer.byteLength / 0x100000).toFixed(1)} MB, ${String(error)}\n${stack}`)
    const message = tryCatch(() => readPanicMessage(engine, memory))
    if (message.status === "failure" || message.value.length === 0) {
        return error instanceof Error ? error : new Error(`engine threw ${String(error)}`)
    }
    return new Error(`wasm panic: ${message.value}`, {cause: error})
}

// `track` receives every plugin load so the host's loading query waits for it (export, first render)
export const createWclapBridges = (memory: WebAssembly.Memory, sampleRate: number, engineToClient: EngineToClient,
                                   track: Procedure<Promise<unknown>> = () => {}): WclapBridges =>
    new WclapBridges(memory, sampleRate, {
        loadBundle: url => engineToClient.fetchWclapBundle(url),
        sendGui: (uuid, bytes) => engineToClient.wclapSend(uuid, bytes),
        sendState: (uuid, bytes, url, clapId, cause) => engineToClient.wclapState(uuid, bytes, url, clapId, cause),
        sendParams: (uuid, params) => engineToClient.wclapParams(uuid, params),
        sendParam: (uuid, paramId, value, gesture) => engineToClient.wclapParam(uuid, paramId, value, gesture),
        sendHovered: (uuid, paramId) => engineToClient.wclapHovered(uuid, paramId),
        requestGuiResize: (uuid, width, height) => engineToClient.wclapResizeGui(uuid, width, height),
        requestGuiShow: uuid => engineToClient.wclapShowGui(uuid),
        requestGuiHide: uuid => engineToClient.wclapHideGui(uuid),
        sendStatus: (uuid, status) => engineToClient.wclapStatus(uuid, status),
        requestSave: uuid => engineToClient.wclapRequestSave(uuid),
        track
    })

export const instantiateWasmEngine = (modules: WasmEngineModules, memory: WebAssembly.Memory,
                                      sampleRate: number, engineToClient: EngineToClient,
                                      wclapBridges: WclapBridges = createWclapBridges(memory, sampleRate, engineToClient),
                                      broadcaster: Provider<Nullable<LiveStreamBroadcaster>> = () => null,
                                      jobBridges: JobBridges = new JobBridges(memory,
                                          () => Promise.reject(new Error("this host runs no plugin workers")),
                                          message => engineToClient.log(message)),
                                      trackNamLoad: Procedure<Promise<unknown>> = EmptyProcedure)
    : { engine: EngineExports, scriptBridges: ScriptBridges, link: LinkDevice } => {
    Error.stackTraceLimit = 50 // Chrome keeps 10 frames, the panic handler alone fills most of them
    const table = new WebAssembly.Table({initial: ENGINE_TABLE_RESERVE, element: "anyfunc"})
    const now: Provider<number> = isDefined(globalThis.performance)
        ? () => performance.now() * 1000.0 : () => Date.now() * 1000.0
    const exports = new WebAssembly.Instance(modules.engineModule,
        {env: {memory, __indirect_function_table: table, host_perf_now: now}}).exports
    if (!isEngineExports(exports)) {throw new Error("the engine module lacks its exports")}
    const engine = withUnsignedPointers(exports)
    engine.init(sampleRate)
    wclapBridges.attachEngine(engine)
    jobBridges.attachEngine(engine)
    const scriptBridges = new ScriptBridges(memory, engine, sampleRate,
        (uuid, message) => engineToClient.deviceMessage(uuid, message), broadcaster)
    const namBridges = new NamBridges(memory, () => engineToClient.fetchNamWasm(), sampleRate, trackNamLoad,
        device => engineToClient.notice({type: "model-rejected", device}))
    const bridgesFor = (boxType: string): BridgeImports => ({
        ...(SCRIPT_BRIDGE_DEVICES.includes(boxType) ? scriptBridges.imports() : {}),
        ...(NAM_BRIDGE_DEVICES.includes(boxType) ? namBridges.imports() : {}),
        ...(WCLAP_BRIDGE_DEVICES.includes(boxType) ? wclapBridges.imports() : {}),
        ...jobBridges.importsFor(boxType)
    })
    const link: LinkDevice = (deviceModule, boxType) =>
        linkDevice(engine, memory, table, deviceModule, boxType, sampleRate, bridgesFor(boxType))
    modules.deviceModules.forEach((deviceModule, index) => {
        const boxType = modules.deviceBoxTypes[index]
        const linked = tryCatch(() => link(deviceModule, boxType))
        if (linked.status === "failure") {
            engineToClient.log(`device '${boxType}' not linked, it stays silent: ${reasonOf(linked.error)}`)
        }
    })
    modules.composites.forEach(composite => registerComposite(engine, memory, composite))
    modules.effectComposites.forEach(composite => registerEffectComposite(engine, memory, composite))
    return {engine, scriptBridges, link}
}

export type LinkDevice = (deviceModule: WebAssembly.Module, boxType: string) => void

// the device module by its box type, null when no module realizes that type
export type FetchDevice = Func<string, Promise<Nullable<WebAssembly.Module>>>

// a device that did not load stays silent, the user is told why
export type DeviceUnavailable = (boxType: string, reason: string) => void

const DEVICE_NAME_CAPACITY = 256

// a device without a module or a failed load is asked for again by the next box of its type, a failed link is not
export const drainDeviceRequests = (engine: EngineExports, memory: WebAssembly.Memory, fetchDevice: FetchDevice,
                                    link: LinkDevice, pending: Set<Promise<unknown>>, onError: Procedure<unknown>,
                                    drained: Procedure<void>, log: Procedure<string>,
                                    unavailable: DeviceUnavailable = (boxType, reason) =>
                                        log(`device '${boxType}' stays silent: ${reason}`)): void => {
    const track = (promise: Promise<unknown>): void => {
        const guarded = promise.catch(onError)
        pending.add(guarded)
        guarded.finally(() => pending.delete(guarded))
    }
    const forget = (boxType: string): void => engine.device_forget_request(writeName(engine, memory, boxType))
    for (; ;) {
        const pointer = engine.input_reserve(DEVICE_NAME_CAPACITY)
        const length = engine.device_take_request(pointer, DEVICE_NAME_CAPACITY)
        if (length < 0) {break}
        const boxType = decodeUtf8(new Uint8Array(memory.buffer, pointer, length))
        track(fetchDevice(boxType).then(deviceModule => {
            if (isNull(deviceModule)) {
                forget(boxType)
                log(`no device module for '${boxType}'`)
                return
            }
            const linked = tryCatch(() => link(deviceModule, boxType))
            if (linked.status === "failure") {
                unavailable(boxType, `its module does not link: ${reasonOf(linked.error)}`)
                return
            }
            engine.devices_linked()
            drained()
        }, (reason: unknown) => {
            forget(boxType)
            unavailable(boxType, `its module did not load: ${reasonOf(reason)}`)
        }))
    }
}

// waits for loads that start while waiting too (a linked device asks for its samples)
export const settleResources = async (pending: Set<Promise<unknown>>): Promise<void> => {
    while (pending.size > 0) {await Promise.all(pending)}
}

// loads every queued sample and soundfont, a failed sample plays one frame of silence, a trap goes to `onError`
export const drainResourceRequests = (engine: EngineExports, memory: WebAssembly.Memory,
                                      engineToClient: EngineToClient, pending: Set<Promise<unknown>>,
                                      fallbackSampleRate: number, onError: Procedure<unknown>,
                                      fetchSample: boolean = isDefined(engineToClient.fetchSample)): void => {
    const track = (promise: Promise<unknown>): void => {
        const guarded = promise.catch(onError)
        pending.add(guarded)
        guarded.finally(() => pending.delete(guarded))
    }
    for (; ;) {
        const outPtr = engine.input_reserve(16)
        const handle = engine.sample_take_request(outPtr)
        if (handle < 0) {break}
        const uuid = new Uint8Array(memory.buffer, outPtr, 16).slice() as UUID.Bytes
        // a host written before `fetchSample` is asked for its floats
        const fetched: Promise<PcmData> = fetchSample && isDefined(engineToClient.fetchSample)
            ? engineToClient.fetchSample(uuid)
            : engineToClient.fetchAudio(uuid).then(audio => ({format: "float32", ...audio}))
        track(fetched.then(data => {
            const {numberOfFrames, numberOfChannels, sampleRate: dataRate} = data
            const bytesPerChannel = numberOfFrames * (data.format === "int16" ? Int16Array.BYTES_PER_ELEMENT : Float32Array.BYTES_PER_ELEMENT)
            const byteLength = numberOfChannels * bytesPerChannel
            const pointer = byteLength <= 0xFFFFFFFF ? engine.sample_allocate(handle, byteLength) : 0
            // A dead handle (its slot was freed + generation-bumped between the request and this async
            // delivery — e.g. the AudioFileBox delete/recreate churn when a recorded take is finalized)
            // returns 0. Writing the frames at address 0 would corrupt the engine's own memory, so skip:
            // the engine re-requests against the fresh handle when the new box syncs.
            // The same 0 comes back when the frames do not fit, the slot then never resolves and plays silence.
            if (pointer === 0) {
                engineToClient.log(`sample not loaded: removed or does not fit into the engine memory (${byteLength} bytes)`)
                return
            }
            if (data.format === "int16") {
                for (let channel = 0; channel < numberOfChannels; channel++) {
                    new Int16Array(memory.buffer, pointer + channel * bytesPerChannel, numberOfFrames)
                        .set(data.frames[channel])
                }
                engine.sample_set_ready_i16(handle, numberOfFrames, numberOfChannels, dataRate)
                return
            }
            for (let channel = 0; channel < numberOfChannels; channel++) {
                new Float32Array(memory.buffer, pointer + channel * bytesPerChannel, numberOfFrames)
                    .set(data.frames[channel])
            }
            engine.sample_set_ready(handle, numberOfFrames, numberOfChannels, dataRate)
        }, (reason: unknown) => {
            engine.sample_allocate(handle, 4)
            engine.sample_set_ready(handle, 1, 1, fallbackSampleRate)
            engineToClient.log(`sample load failed: ${reason}`)
        }))
    }
    for (; ;) {
        const outPtr = engine.input_reserve(16)
        const handle = engine.soundfont_take_request(outPtr)
        if (handle < 0) {break}
        const uuid = new Uint8Array(memory.buffer, outPtr, 16).slice() as UUID.Bytes
        track(engineToClient.fetchSoundfont(uuid).then(soundfont => {
            const simplified = describeSoundfont(soundfont)
            const byteLength = soundfontByteLength(simplified)
            const pointer = byteLength <= 0xFFFFFFFF ? engine.soundfont_allocate(handle, byteLength) : 0
            if (pointer === 0) { // dead handle or no room (see the sample path): writing at 0 would corrupt memory
                engineToClient.log(`soundfont not loaded: no allocation for ${byteLength} bytes`)
                return
            }
            writeSoundfont(simplified, memory.buffer, pointer)
            engine.soundfont_set_ready(handle)
        }, (reason: unknown) => engineToClient.log(`soundfont load failed: ${reason}`)))
    }
}
