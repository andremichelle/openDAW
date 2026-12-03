// Boot cost of the engine and its device modules (plans/opendaw-plugins.md, step 1): bytes, compile time and the
// link time of every device, which runs on the audio thread once devices load on demand.
// Run: npx vitest run boot-cost-bench (core-wasm package, after build:wasm)
import * as path from "node:path"
import {readFileSync} from "node:fs"
import {describe, it} from "vitest"
import {UUID} from "@opendaw/lib-std"
import {ScriptBridges, ScriptEngine} from "../src/script-bridge"
import {NamBridges} from "../src/nam-bridge"
import {WclapBridges} from "../src/wclap/wclap-bridge"
import {linkDevice} from "../src/device-linker"
import {DEVICES} from "../src/engine-modules"
import {EngineExports, withUnsignedPointers} from "../src/engine-exports"

const DIST = path.resolve(__dirname, "../dist")
const SAMPLE_RATE = 48000
const RUNS = 5

const median = (values: Array<number>): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]

describe("boot cost", () => {
    it("measures compile and link of the engine and every device", async () => {
        const engineBytes = readFileSync(path.join(DIST, "wasm", "engine.wasm"))
        const devices = DEVICES.map(({url, boxType}) => ({boxType, bytes: readFileSync(path.join(DIST, url.slice(1)))}))
        const compileAll: Array<number> = []
        const compileEngine: Array<number> = []
        const links = new Map<string, Array<number>>()
        for (let run = 0; run < RUNS; run++) {
            const engineStart = performance.now()
            const engineModule = await WebAssembly.compile(engineBytes)
            compileEngine.push(performance.now() - engineStart)
            const allStart = performance.now()
            const modules = await Promise.all(devices.map(({bytes}) => WebAssembly.compile(bytes)))
            compileAll.push(performance.now() - allStart + compileEngine[run])
            const memory = new WebAssembly.Memory({initial: 256})
            const table = new WebAssembly.Table({initial: 512, element: "anyfunc"})
            const engine: any = withUnsignedPointers(new WebAssembly.Instance(engineModule, {env: {
                memory, __indirect_function_table: table, host_perf_now: () => performance.now() * 1000.0
            }}).exports as unknown as EngineExports)
            engine.init(SAMPLE_RATE)
            ;(globalThis as any).sampleRate = SAMPLE_RATE
            const scriptBridges = new ScriptBridges(memory, engine as ScriptEngine, SAMPLE_RATE, () => {}, () => null)
            const namBridges = new NamBridges(memory, () => Promise.reject(new Error("no nam")), SAMPLE_RATE)
            const wclapBridges = new WclapBridges(memory, SAMPLE_RATE, {
                loadBundle: () => Promise.reject(new Error("no wclap")),
                sendGui: () => {}, sendState: () => {}, sendParams: () => {}, sendParam: () => {}, sendHovered: () => {},
                requestGuiResize: () => {}, requestGuiShow: () => {}, requestGuiHide: () => {},
                sendStatus: () => {}, requestSave: () => {}, track: () => {}
            })
            wclapBridges.attachEngine(engine)
            const imports = {...scriptBridges.imports(), ...namBridges.imports(), ...wclapBridges.imports()}
            modules.forEach((module, index) => {
                const {boxType} = devices[index]
                const start = performance.now()
                linkDevice(engine, memory, table, module, boxType, SAMPLE_RATE, imports)
                const list = links.get(boxType) ?? []
                list.push(performance.now() - start)
                links.set(boxType, list)
            })
            UUID.generate()
        }
        const deviceBytes = devices.reduce((sum, {bytes}) => sum + bytes.byteLength, 0)
        const linkMedians = devices.map(({boxType, bytes}) => ({boxType, kb: bytes.byteLength / 1024, ms: median(links.get(boxType)!)}))
            .sort((a, b) => b.ms - a.ms)
        const blockMs = 128 / SAMPLE_RATE * 1000
        console.log([
            `engine ${(engineBytes.byteLength / 1024).toFixed(0)} KB, ${devices.length} devices ${(deviceBytes / 1024).toFixed(0)} KB`,
            `compile engine ${median(compileEngine).toFixed(1)} ms, compile engine + devices ${median(compileAll).toFixed(1)} ms`,
            `link all devices ${linkMedians.reduce((sum, {ms}) => sum + ms, 0).toFixed(1)} ms, one render block ${blockMs.toFixed(2)} ms`,
            "slowest links:",
            ...linkMedians.slice(0, 8).map(({boxType, kb, ms}) => `  ${boxType} ${kb.toFixed(0)} KB ${ms.toFixed(2)} ms`)
        ].join("\n"))
    }, 120_000)
})
