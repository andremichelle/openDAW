// The consumer smoke test: everything a host needs must be present and coherent in dist/ ALONE — the
// published surface. Catches packaging regressions (a missing artifact, a stray relative import escaping
// the package, a device table entry without its built plugin) before publish.
import {describe, expect, it, vi} from "vitest"
import * as path from "node:path"
import {existsSync, readFileSync} from "node:fs"

const dist = path.resolve(__dirname, "../dist")
// dist/index.js reaches @opendaw/studio-core, which touches DOM globals at module scope; node has none.
vi.stubGlobal("AudioWorkletNode", class {})

describe("dist smoke", () => {
    it("ships the api, the prebuilt bundles and the binaries", () => {
        for (const file of ["index.js", "index.d.ts", "wasm-processor.js", "wasm-offline-worker.js", "wasm/engine.wasm"]) {
            expect(existsSync(path.join(dist, file)), file).toBe(true)
        }
    })
    it("main-thread api resolves from dist alone", async () => {
        const api = await import(path.join(dist, "index.js"))
        expect(typeof api.WasmEngine.install).toBe("function")
        expect(typeof api.loadEngineModules).toBe("function")
    })
    it("every device table entry and plugin worker has its built module (and vice versa)", async () => {
        const {DEVICES} = await import(path.join(dist, "index.js"))
        const {PluginCatalogue} = await import("@opendaw/studio-adapters")
        // the stock plugins with a schema are built by @opendaw/stock-plugins, their modules are not in this dist
        const workerFiles: Array<string> = PluginCatalogue.stock
            .filter(({schema}: { schema?: unknown }) => schema === undefined)
            .flatMap(({workers}: { workers?: ReadonlyArray<string> }) => workers ?? [])
        const tableFiles = [...DEVICES.map((device: { url: string }) => path.basename(device.url)), ...workerFiles].sort()
        const {readdirSync} = await import("node:fs")
        const builtFiles = readdirSync(path.join(dist, "wasm/plugins")).filter(name => name.endsWith(".wasm")).sort()
        expect(builtFiles).toEqual(tableFiles)
    })
    it("every stock plugin module is built by @opendaw/stock-plugins", async () => {
        const {pluginDevices} = await import(path.join(dist, "index.js"))
        const {existsSync} = await import("node:fs")
        const pluginsDist = path.resolve(dist, "../../stock-plugins/dist/plugins")
        expect(pluginDevices().length).toBeGreaterThan(0)
        pluginDevices().forEach(({url}: { url: string }) => expect(existsSync(path.join(pluginsDist, url.slice(1))), url).toBe(true))
    })
    it("the worklet bundle registers the processor and shims the scope first", () => {
        const source = readFileSync(path.join(dist, "wasm-processor.js"), "utf8")
        expect(source).toContain("engine-wasm-processor")
        expect(source.indexOf("self??=globalThis")).toBeGreaterThanOrEqual(0)
        expect(source.indexOf("self??=globalThis")).toBeLessThan(source.indexOf("registerProcessor"))
        // Unguarded module-scope TextDecoder construction kills the worklet before registerProcessor
        // (AudioWorkletGlobalScope has none). Guarded `typeof TextDecoder` usage (Emscripten glue) is fine.
        expect(source).not.toMatch(/(?<!typeof TextDecoder<"u"\?)new TextDecoder/)
    })
    it("the engine binary compiles", async () => {
        const bytes = readFileSync(path.join(dist, "wasm/engine.wasm"))
        const module = await WebAssembly.compile(bytes)
        expect(WebAssembly.Module.exports(module).some(entry => entry.name === "render")).toBe(true)
    })
    // A JS->wasm call SILENTLY drops surplus arguments, so a binary left behind by an ABI change does not
    // throw: it just ignores the new parameter. `set_stem_export(count, metronomeStem)` against a stale
    // 1-parameter engine would render a metronome stem into a staging buffer sized one pair short. Pin the
    // arity of the exports whose signature the offline worker depends on.
    it("the metronome/stem exports match the arity the offline worker calls them with", async () => {
        const bytes = readFileSync(path.join(dist, "wasm/engine.wasm"))
        const module = await WebAssembly.compile(bytes)
        const imports: WebAssembly.Imports = {}
        for (const entry of WebAssembly.Module.imports(module)) {
            const moduleImports: WebAssembly.ModuleImports = imports[entry.module] ??= {}
            moduleImports[entry.name] =
                entry.kind === "function" ? () => 0
                    : entry.kind === "memory" ? new WebAssembly.Memory({initial: 256, maximum: 16384})
                        : entry.kind === "table" ? new WebAssembly.Table({initial: 1024, element: "anyfunc"})
                            : new WebAssembly.Global({value: "i32", mutable: false}, 0)
        }
        const {exports} = await WebAssembly.instantiate(module, imports)
        const arity = (name: string): number => (exports[name] as CallableFunction).length
        expect(arity("set_stem_export"), "count + metronomeStem").toBe(2)
        expect(arity("set_metronome_enabled")).toBe(1)
        expect(arity("set_metronome_gain")).toBe(1)
        expect(arity("set_metronome_beat_sub_division")).toBe(1)
        expect(arity("set_metronome_monophonic")).toBe(1)
        expect(arity("click_allocate"), "frameCount + channels").toBe(2)
        expect(arity("set_click_sound"), "index + frameCount + channels + sampleRate").toBe(4)
    })
})
