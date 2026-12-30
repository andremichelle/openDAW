// Shared WASM-engine boot + resource plumbing for BOTH studio hosts: the realtime worklet processor and
// the offline render worker. Links the engine + device side-modules (with the script/NAM bridges) and
// runs the sample/soundfont load handshakes over the UNCHANGED EngineToClient RPC.
import {isDefined, Nullable, Procedure, Provider, tryCatch, UUID} from "@opendaw/lib-std"
import {PcmData} from "@opendaw/lib-dsp"
import {LiveStreamBroadcaster} from "@opendaw/lib-fusion"
import {EngineToClient} from "@opendaw/studio-adapters"
import {EngineExports, readPanicMessage, withUnsignedPointers} from "./engine-exports"
import {CompositeSpec, EffectCompositeSpec} from "./engine-modules"
import {linkDevice, registerComposite, registerEffectComposite} from "./device-linker"
import {ScriptBridges, ScriptEngine} from "./script-bridge"
import {NamBridges} from "./nam-bridge"
import {WclapBridges} from "./wclap/wclap-bridge"
import {describeSoundfont, soundfontByteLength, writeSoundfont} from "./soundfont-simplify"

export const ENGINE_TABLE_RESERVE = 512 // shared table slots reserved for the engine's own functions (it needs ~343)

export type WasmEngineModules = {
    engineModule: WebAssembly.Module
    deviceModules: ReadonlyArray<WebAssembly.Module>
    deviceBoxTypes: ReadonlyArray<string>
    composites: ReadonlyArray<CompositeSpec>
    effectComposites: ReadonlyArray<EffectCompositeSpec>
}

// A wasm trap surfaces as an anonymous "RuntimeError: unreachable" (panic=abort strips the message);
// the engine's panic handler deposits the real message + location into a static buffer first, so attach
// it before the error leaves the host.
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
                                      broadcaster: Provider<Nullable<LiveStreamBroadcaster>> = () => null)
    : { engine: EngineExports, scriptBridges: ScriptBridges } => {
    Error.stackTraceLimit = 50 // Chrome keeps 10 frames, the panic handler alone fills most of them
    const table = new WebAssembly.Table({initial: ENGINE_TABLE_RESERVE, element: "anyfunc"})
    const now: Provider<number> = isDefined(globalThis.performance)
        ? () => performance.now() * 1000.0 : () => Date.now() * 1000.0
    const engine = withUnsignedPointers(new WebAssembly.Instance(modules.engineModule,
        {env: {memory, __indirect_function_table: table, host_perf_now: now}}).exports as unknown as EngineExports)
    engine.init(sampleRate)
    wclapBridges.attachEngine(engine)
    const scriptBridges = new ScriptBridges(memory, engine as unknown as ScriptEngine, sampleRate,
        (uuid, message) => engineToClient.deviceMessage(uuid, message), broadcaster)
    const namBridges = new NamBridges(memory, () => engineToClient.fetchNamWasm(), sampleRate,
        device => engineToClient.notice({type: "model-rejected", device}))
    const bridgeImports = {...scriptBridges.imports(), ...namBridges.imports(), ...wclapBridges.imports()}
    modules.deviceModules.forEach((deviceModule, index) =>
        linkDevice(engine, memory, table, deviceModule, modules.deviceBoxTypes[index], sampleRate, bridgeImports))
    modules.composites.forEach(composite => registerComposite(engine, memory, composite))
    modules.effectComposites.forEach(composite => registerEffectComposite(engine, memory, composite))
    return {engine, scriptBridges}
}

// Pop every sample/soundfont the engine queued and run the load handshake for each: fetch + decode over
// the EngineToClient RPC, write into the engine allocation, mark ready. Each runs as its own async chain
// tracked in `pending` (queryLoadingComplete awaits them); a failed sample resolves as 1-frame silence.
// A throw INSIDE a continuation (an engine trap while writing the allocation) would otherwise vanish as
// an unhandled rejection in the host's global scope, so it routes into `onError`.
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
