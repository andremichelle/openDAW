import {Func, isDefined, Optional, panic} from "@opendaw/lib-std"
import * as LibStd from "@opendaw/lib-std"
import * as LibJsx from "@opendaw/lib-jsx"
import * as LibDom from "@opendaw/lib-dom"
import {PluginEditorContext} from "@opendaw/studio-adapters"
import {SharedModules} from "@opendaw/stock-plugins/src/SharedModules"

export type EditorModule = { readonly default: Func<PluginEditorContext, HTMLElement> }

// Loads a plugin's editor.js. Its imports of the shared libraries (@opendaw/stock-plugins SharedModules) are pointed at
// modules that hand over the studio's own instances, a second copy of a library would not share its state
// (plans/opendaw-plugin-fold.md, section 5.4).
export namespace PluginEditorModules {
    const registryKey = Symbol.for("openDAW.plugin-modules")
    const instances: ReadonlyMap<string, object> = new Map<string, object>([
        ["@opendaw/lib-std", LibStd], ["@opendaw/lib-jsx", LibJsx], ["@opendaw/lib-dom", LibDom]
    ])
    const loaded: Map<string, Promise<EditorModule>> = new Map()

    // the studio's instance of every library editor.js is built against
    const sharedInstances = (): ReadonlyMap<string, object> => new Map(SharedModules.map(name =>
        [name, instances.get(name) ?? panic(`The studio holds no instance of '${name}' to hand to plugin editors`)]))
    const identifier = /^[A-Za-z_$][A-Za-z0-9_$]*$/

    // a module re-exporting one shared library from the registry
    const moduleOf = (name: string, namespace: object): string => {
        const exports = Object.keys(namespace).filter(key => identifier.test(key) && key !== "default")
            .map(key => `export const ${key} = library.${key}`)
        return [`const library = globalThis[Symbol.for("openDAW.plugin-modules")].get(${JSON.stringify(name)})`, ...exports].join("\n")
    }

    const blobUrl = (code: string): string => URL.createObjectURL(new Blob([code], {type: "text/javascript"}))

    const sharedUrls = (): ReadonlyMap<string, string> => {
        const shared = sharedInstances()
        Reflect.set(globalThis, registryKey, shared)
        return new Map(Array.from(shared.entries()).map(([name, namespace]) => [name, blobUrl(moduleOf(name, namespace))]))
    }

    const urls: { shims: Optional<ReadonlyMap<string, string>> } = {shims: undefined}

    const isEditorModule = (value: unknown): value is EditorModule =>
        isDefined(value) && typeof Reflect.get(Object(value), "default") === "function"

    // the editor module at `url`, loaded once
    export const load = (url: string): Promise<EditorModule> => {
        const existing = loaded.get(url)
        if (isDefined(existing)) {return existing}
        const shims = urls.shims ?? sharedUrls()
        urls.shims = shims
        const module = fetch(url)
            .then(response => response.ok ? response.text() : Promise.reject(new Error(`${url}: ${response.status}`)))
            .then(code => code.replace(/(from\s*)(["'])(@opendaw\/[a-z-]+)\2/g, (match, keyword: string, _quote: string, name: string) => {
                const shim = shims.get(name)
                return isDefined(shim) ? `${keyword}${JSON.stringify(shim)}` : match
            }))
            .then(code => import(/* @vite-ignore */ blobUrl(code)))
            .then((value: unknown) => isEditorModule(value) ? value : Promise.reject(new Error(`${url} exports no editor`)))
        loaded.set(url, module)
        module.catch(() => loaded.delete(url))
        return module
    }
}
