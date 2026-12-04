// Loads the REAL engine.wasm AND every device side-module (delay, gate, vaporisateur, playfield slot, …) the
// same way the AudioWorklet does (engine-processor.ts), so a test can drive the actual DSP graph — not the
// bare engine with an empty device table. Reuse this for any test that needs real devices / composites.

import type {LiveStreamBroadcaster} from "@opendaw/lib-fusion"
import * as path from "node:path"
import {readFileSync} from "node:fs"
import {createRequire} from "node:module"
import {UUID, isDefined} from "@opendaw/lib-std"
import {ScriptBridges, ScriptEngine} from "../../src/script-bridge"
import {NamBridges} from "../../src/nam-bridge"
import {WclapBridges, WclapHostCallbacks} from "../../src/wclap/wclap-bridge"
import {linkDevice, registerComposite, registerEffectComposite} from "../../src/device-linker"
import {COMPOSITES, CompositeSpec, EFFECT_COMPOSITES, DEVICES as DEVICE_URLS, PLUGIN_DEVICES} from "../../src/engine-modules"
import {EngineExports, withUnsignedPointers} from "../../src/engine-exports"
import {JobBridges} from "../../src/job-bridge"
import {workerModuleUrl} from "../../src/job-workers"
import {WasmProtocol, WasmRuntime} from "@opendaw/lib-wasm-worker"
import {PluginCatalogue} from "@opendaw/studio-adapters"

const DIST = path.resolve(__dirname, "../../dist")

export const GUARD_ENGINE_WASM = path.join(DIST, "wasm-guard", "engine.wasm")

let engineWasmPath = path.join(DIST, "wasm", "engine.wasm")

// The heap stress tests run on the heap-guard engine (build-guard-engine.sh); every other test on the release one.
export const useEngineWasm = (file: string): void => {engineWasmPath = file}

// ONE device/composite list for every context: the production tables from engine-modules, with the vite
// URL mapped to the dist/ file name. The former local copies had already drifted (wrong composite cell
// field keys), which is exactly why they are gone.
// the stock plugins' modules, built by @opendaw/stock-plugins
export const PLUGINS_DIST = path.resolve(__dirname, "../../../stock-plugins/dist/plugins")

// every device module as an absolute file: this package's build and the stock plugins' build
export const DEVICE_FILES: ReadonlyArray<{file: string, boxType: string}> = [
    ...DEVICE_URLS.map(({url, boxType}) => ({file: path.join(DIST, url.slice(1)), boxType})),
    ...PLUGIN_DEVICES.map(({url, boxType}) => ({file: path.join(PLUGINS_DIST, url.slice(1)), boxType}))
]

// a device module's file by its name (`device_fold.wasm`), wherever it is built
export const deviceModuleFile = (name: string): string =>
    DEVICE_FILES.find(({file}) => path.basename(file) === name)?.file ?? path.join(DIST, "wasm", "plugins", name)

export type FullEngine = {
    engine: any
    memory: WebAssembly.Memory
    namBridges: NamBridges
    scriptBridges: ScriptBridges
    wclapBridges: WclapBridges
    // the worker jobs of device plugins, served in-process from the built worker modules when `jobs` is on
    jobBridges: JobBridges
    deviceBuilds(): number
    // Feed a synthetic sample to every load the engine has queued (on seeing an AudioFileBox), so sample-based
    // devices (a Playfield slot) are AUDIBLE in tests. Returns how many it satisfied. The real loader fetches +
    // decodes a file; here we write a fixed 0.5 s 220 Hz mono tone, which is enough to assert real signal. Call
    // it after building the project (and again after any edit that adds a sample).
    drainSamples(): number
    drainSoundfonts(build: (uuid: string) => ArrayBuffer): number
    // links a device module after boot, as the worklet does for a device loaded on demand
    link(module: WebAssembly.Module, boxType: string): void
}

export const loadFullEngine = async (sampleRate = 48000,
                                     onScriptMessage: (uuid: string, message: string) => void = () => {},
                                     broadcaster: () => LiveStreamBroadcaster | null = () => null,
                                     wclap: Partial<WclapHostCallbacks> = {},
                                     extraDevices: ReadonlyArray<{file: string, boxType: string}> = [],
                                     composites: ReadonlyArray<CompositeSpec> = COMPOSITES,
                                     onDemand: ReadonlySet<string> = new Set(),
                                     jobs = false): Promise<FullEngine> => {
    const memory = new WebAssembly.Memory({initial: 256})
    const table = new WebAssembly.Table({initial: 512, element: "anyfunc"})
    const engineModule = await WebAssembly.compile(readFileSync(engineWasmPath))
    const engine: any = withUnsignedPointers(new WebAssembly.Instance(engineModule, {env: {
        memory, __indirect_function_table: table,
        host_perf_now: () => performance.now() * 1000.0 // micros clock for the render profiler
    }}).exports as unknown as EngineExports)
    engine.init(sampleRate)
    // User scripts read the `sampleRate` global (an AudioWorkletGlobalScope built-in); provide it in node so the
    // scriptable devices behave exactly as in the worklet.
    ;(globalThis as any).sampleRate = sampleRate
    // The script bridge runs the scriptable devices' user JavaScript over the shared memory (see script-bridge.ts).
    const scriptBridges = new ScriptBridges(memory, engine as ScriptEngine, sampleRate, onScriptMessage, broadcaster)
    // The nam bridge runs the NeuralAmp devices' nam-wasm inference; in node the binary comes from the package.
    const namBridges = new NamBridges(memory, async () => {
        const namWasmPath = createRequire(path.join(__dirname, "load-full-engine.ts")).resolve("@opendaw/nam-wasm/nam.wasm")
        const bytes = readFileSync(namWasmPath)
        // A node Buffer can sit at an offset inside a pooled ArrayBuffer; hand over exactly the file's bytes.
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
    }, sampleRate)
    // The wclap bridge hosts CLAP plugins; without a loader from the test it rejects and the device passes through.
    const wclapBridges = new WclapBridges(memory, sampleRate, {
        loadBundle: () => Promise.reject(new Error("no wclap bundles in node tests")),
        sendGui: () => {}, sendState: () => {}, sendParams: () => {}, sendParam: () => {}, sendHovered: () => {},
        requestGuiResize: () => {}, requestGuiShow: () => {}, requestGuiHide: () => {},
        sendStatus: () => {}, requestSave: () => {}, track: () => {},
        ...wclap
    })
    wclapBridges.attachEngine(engine) // as instantiateWasmEngine does: the bridge resolves the slots' samples
    const bridgeImports = {...scriptBridges.imports(), ...namBridges.imports(), ...wclapBridges.imports()}
    // a plugin worker in this thread: the worker module from dist runs in a WasmRuntime behind a channel
    const jobBridges: JobBridges = new JobBridges(memory, (boxType, index) => {
        // a stock plugin with a schema brings its workers in its own folder, as its package serves them
        const url = workerModuleUrl(DIST, boxType, index, (plugin, at) => PluginCatalogue.byBoxType(plugin)
            .mapOr(({id, schema, workers}) => isDefined(schema) && isDefined(workers?.[at]) ? path.join(PLUGINS_DIST, id, workers[at]) : null, null))
        if (url === null) {
            setTimeout(() => jobBridges.failed(boxType, index, "the plugin has no such worker"))
            return
        }
        const module = new WebAssembly.Module(readFileSync(url))
        const channel = new MessageChannel()
        const listeners: Array<(message: WasmProtocol.ToWorker) => void> = []
        new WasmRuntime({post: (message, transfer) => channel.port1.postMessage(message, transfer), listen: listener => listeners.push(listener)})
        channel.port1.onmessage = (event: MessageEvent<WasmProtocol.ToWorker>) => listeners.forEach(listener => listener(event.data))
        listeners.forEach(listener => listener({type: "init", module}))
        setTimeout(() => jobBridges.connected(boxType, index, channel.port2))
    }, message => console.warn(message))
    jobBridges.attachEngine(engine)
    const importsFor = (boxType: string) => jobs ? {...bridgeImports, ...jobBridges.importsFor(boxType)} : bridgeImports

    for (const {file, boxType} of [...DEVICE_FILES.filter(({boxType}) => !onDemand.has(boxType)), ...extraDevices]) {
        const module = await WebAssembly.compile(readFileSync(file))
        linkDevice(engine, memory, table, module, boxType, sampleRate, importsFor(boxType))
    }
    for (const composite of composites) {
        registerComposite(engine, memory, composite)
    }
    for (const composite of EFFECT_COMPOSITES) {
        registerEffectComposite(engine, memory, composite)
    }
    const drainSamples = (): number => {
        let satisfied = 0
        for (; ;) {
            const requestPtr = engine.input_reserve(16)
            const handle = engine.sample_take_request(requestPtr)
            if (handle < 0) {break}
            const frameCount = Math.floor(sampleRate * 0.5)
            const channelCount = 1
            const byteLength = frameCount * channelCount * Float32Array.BYTES_PER_ELEMENT
            const pointer = engine.sample_allocate(handle, byteLength)
            const frames = new Float32Array(memory.buffer, pointer, frameCount)
            for (let frame = 0; frame < frameCount; frame++) {
                frames[frame] = 0.5 * Math.sin((2 * Math.PI * 220 * frame) / sampleRate)
            }
            engine.sample_set_ready(handle, frameCount, channelCount, sampleRate)
            satisfied++
        }
        return satisfied
    }
    // Satisfy pending soundfont requests: the test supplies the simplified blob bytes for each requested uuid
    // (mirrors the main-thread SoundfontLoader that builds the blob from the parsed .sf2).
    const drainSoundfonts = (build: (uuid: string) => ArrayBuffer): number => {
        let satisfied = 0
        for (; ;) {
            const requestPtr = engine.input_reserve(16)
            const handle = engine.soundfont_take_request(requestPtr)
            if (handle < 0) {break}
            const uuid = UUID.toString(new Uint8Array(memory.buffer.slice(requestPtr, requestPtr + 16)) as UUID.Bytes)
            const blob = new Uint8Array(build(uuid))
            const pointer = engine.soundfont_allocate(handle, blob.byteLength)
            new Uint8Array(memory.buffer, pointer, blob.byteLength).set(blob)
            engine.soundfont_set_ready(handle)
            satisfied++
        }
        return satisfied
    }
    const link = (module: WebAssembly.Module, boxType: string): void =>
        linkDevice(engine, memory, table, module, boxType, sampleRate, importsFor(boxType))
    return {engine, memory, namBridges, scriptBridges, wclapBridges, jobBridges, deviceBuilds: () => engine.device_build_count() >>> 0, drainSamples, drainSoundfonts, link}
}
