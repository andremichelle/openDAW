import {isDefined} from "@opendaw/lib-std"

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
}
