import {EmptyExec, isDefined, panic} from "@opendaw/lib-std"
import {PluginEditorContext} from "@opendaw/studio-adapters"
import {PluginPackages} from "@opendaw/studio-core"
import {WasmWorker} from "@opendaw/lib-wasm-worker"
import WasmWorkerUrl from "@opendaw/lib-wasm-worker/worker.js?worker&url"

// The wasm modules of plugin editors' workers, compiled once per url, a failed compile is tried again
export namespace EditorWorkers {
    const compiled: Map<string, Promise<WebAssembly.Module>> = new Map()

    export const compile = (url: string): Promise<WebAssembly.Module> => {
        const existing = compiled.get(url)
        if (isDefined(existing)) {return existing}
        // from the bytes, a plugin's files come without the wasm MIME type streaming compile needs
        const module = fetch(url).then(response => response.ok
            ? response.arrayBuffer().then(bytes => WebAssembly.compile(bytes))
            : Promise.reject(new Error(`Could not load ${url} (${response.status})`)))
        module.catch(() => compiled.delete(url))
        compiled.set(url, module)
        return module
    }

    // the editor worker `file` of the plugin of `boxName`, it must be one its manifest lists
    export const start = (boxName: string, file: string): PluginEditorContext.WasmWorker => {
        const plugin = PluginPackages.byBoxType(boxName).unwrap(`${boxName} is no plugin`)
        if (!(plugin.manifest.editorWorkers ?? []).includes(file)) {return panic(`${boxName}: '${file}' is no editor worker`)}
        const started = compile(plugin.url(file))
            .then(module => WasmWorker.create({name: file, module, endpoint: WasmWorker.fromUrl(WasmWorkerUrl, file)}))
        return {
            call: (method, input, options) => started.then(worker => worker.call(method, input, options)),
            terminate: () => {started.then(worker => worker.terminate(), EmptyExec)}
        }
    }
}
