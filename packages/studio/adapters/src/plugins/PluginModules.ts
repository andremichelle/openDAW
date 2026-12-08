import {Func, isDefined, panic} from "@opendaw/lib-std"

// the caller hands in the import, a dynamic import here would reach the engine's worklet and fail to load
export namespace PluginModules {
    const registryKey = Symbol.for("openDAW.plugin-modules")
    const identifier = /^[A-Za-z_$][A-Za-z0-9_$]*$/
    const shims: Map<string, string> = new Map()

    // a module re-exporting one shared library from the registry
    export const shimOf = (name: string, namespace: object): string => {
        const exports = Object.keys(namespace).filter(key => identifier.test(key) && key !== "default")
            .map(key => `export const ${key} = library.${key}`)
        return [`const library = globalThis[Symbol.for("openDAW.plugin-modules")].get(${JSON.stringify(name)})`, ...exports].join("\n")
    }

    // the module's code with its imports of shared libraries pointed at their shims, any other import stays
    export const rewrite = (code: string, shimUrls: ReadonlyMap<string, string>): string =>
        code.replace(/(from\s*)(["'])(@opendaw\/[a-z-]+)\2/g, (match, keyword: string, _quote: string, name: string) => {
            const url = shimUrls.get(name)
            return isDefined(url) ? `${keyword}${JSON.stringify(url)}` : match
        })

    const blobUrl = (code: string): string => URL.createObjectURL(new Blob([code], {type: "text/javascript"}))

    const registry = (): Map<string, object> => {
        const existing: unknown = Reflect.get(globalThis, registryKey)
        if (existing instanceof Map) {return existing}
        const created = new Map<string, object>()
        Reflect.set(globalThis, registryKey, created)
        return created
    }

    const shimUrlsFor = (shared: ReadonlyMap<string, object>): ReadonlyMap<string, string> =>
        new Map(Array.from(shared.entries()).map(([name, namespace]) => {
            const known = registry().get(name)
            if (isDefined(known) && known !== namespace) {return panic(`Two instances of '${name}' are shared with plugins`)}
            registry().set(name, namespace)
            const url = shims.get(name) ?? blobUrl(shimOf(name, namespace))
            shims.set(name, url)
            return [name, url]
        }))

    // `importer` is the caller's `url => import(url)`
    export const load = (url: string, shared: ReadonlyMap<string, object>,
                         importer: Func<string, Promise<unknown>>): Promise<unknown> => {
        const shimUrls = shimUrlsFor(shared)
        return fetch(url)
            .then(response => response.ok ? response.text() : Promise.reject(new Error(`${url}: ${response.status}`)))
            .then(code => importOnce(blobUrl(rewrite(code, shimUrls)), importer))
    }

    const importOnce = (url: string, importer: Func<string, Promise<unknown>>): Promise<unknown> =>
        importer(url).finally(() => URL.revokeObjectURL(url))

    // a module from its code (a sandboxed frame receives the editor's code over its port)
    export const loadCode = (code: string, shared: ReadonlyMap<string, object>,
                             importer: Func<string, Promise<unknown>>): Promise<unknown> =>
        importOnce(blobUrl(rewrite(code, shimUrlsFor(shared))), importer)
}
