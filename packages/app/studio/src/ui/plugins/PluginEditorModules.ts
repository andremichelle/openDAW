import {Func, isDefined, panic} from "@opendaw/lib-std"
import * as LibStd from "@opendaw/lib-std"
import * as LibJsx from "@opendaw/lib-jsx"
import * as LibDom from "@opendaw/lib-dom"
import * as PluginUi from "@opendaw/plugin-ui"
import {PluginEditorContext, PluginModules} from "@opendaw/studio-adapters"

export type EditorModule = { readonly default: Func<PluginEditorContext, HTMLElement> }

// shared libraries resolve to the studio's own instances, a second copy would not share state
export namespace PluginEditorModules {
    const instances: ReadonlyMap<string, object> = new Map<string, object>([
        ["@opendaw/lib-std", LibStd], ["@opendaw/lib-jsx", LibJsx], ["@opendaw/lib-dom", LibDom],
        ["@opendaw/plugin-ui", PluginUi]
    ])
    const loaded: Map<string, Promise<EditorModule>> = new Map()

    // the studio's instance of every library editor.js is built against
    export const sharedInstances = (): ReadonlyMap<string, object> => new Map(PluginUi.SharedModules.map(name =>
        [name, instances.get(name) ?? panic(`The studio holds no instance of '${name}' to hand to plugin editors`)]))

    const isEditorModule = (value: unknown): value is EditorModule =>
        isDefined(value) && typeof Reflect.get(Object(value), "default") === "function"

    // the editor module at `url`, loaded once
    export const load = (url: string): Promise<EditorModule> => {
        const existing = loaded.get(url)
        if (isDefined(existing)) {return existing}
        const module = PluginModules.load(url, sharedInstances(), source => import(/* @vite-ignore */ source))
            .then((value: unknown) => isEditorModule(value) ? value : Promise.reject(new Error(`${url} exports no editor`)))
        loaded.set(url, module)
        module.catch(() => loaded.delete(url))
        return module
    }
}
