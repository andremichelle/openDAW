import * as LibStd from "@opendaw/lib-std"
import {Func, isDefined, Notifier, Observer, panic, Subscription, Terminable} from "@opendaw/lib-std"
import {GraphBytes} from "@opendaw/lib-box"
import {PluginMigrations, PluginModules} from "@opendaw/studio-adapters"
import {PluginPackage} from "./PluginPackage"
import {PluginPackages} from "./PluginPackages"

export type PluginLoadStep = Func<PluginPackage, Promise<void>>

// A plugin loads once per session, when it first appears in an action, and the action waits for it
// (plans/opendaw-plugins.md, decision 14). Loading runs the steps the host registers in their order: the DSP module
// kept for the engine, the editor module imported, later the migrations and the script module.
export namespace PluginLoader {
    // every host needs a plugin's migrations before it decodes a graph with its boxes, so they install first
    const installMigrations: PluginLoadStep = ({manifest: {boxType, boxes, migrate}, url}) => isDefined(migrate)
        ? PluginModules.load(url(migrate), new Map([["@opendaw/lib-std", LibStd]]), source => import(/* @vite-ignore */ source))
            .then(module => PluginMigrations.isModule(module)
                ? PluginMigrations.install([boxType, ...(boxes ?? []).map(({class: {name}}) => name)], module)
                : panic(`${url(migrate)} exports no migrations`))
        : Promise.resolve()
    const steps: Array<PluginLoadStep> = [installMigrations]
    const loads: Map<string, Promise<PluginPackage>> = new Map()
    const done: Set<string> = new Set()
    const notifier: Notifier<string> = new Notifier()

    export const addStep = (step: PluginLoadStep): Terminable => {
        steps.push(step)
        return {terminate: () => {
            const index = steps.indexOf(step)
            if (index >= 0) {steps.splice(index, 1)}
        }}
    }

    export const isLoaded = (id: string): boolean => done.has(id)

    // notified with the id of every plugin whose load ended
    export const subscribe = (observer: Observer<string>): Subscription => notifier.subscribe(observer)

    // the plugin with `id`, loaded once; a failed load is tried again by the next call
    export const load = (id: string): Promise<PluginPackage> => {
        const existing = loads.get(id)
        if (isDefined(existing)) {return existing}
        const promise = PluginPackages.byId(id).match({
            none: () => Promise.reject(new Error(`No plugin '${id}' is known`)),
            some: async (plugin: PluginPackage): Promise<PluginPackage> => {
                for (const step of [...steps]) {await step(plugin)}
                done.add(id)
                notifier.notify(id)
                return plugin
            }
        })
        loads.set(id, promise)
        promise.catch(() => loads.delete(id))
        return promise
    }

    export const ensure = async (ids: Iterable<string>): Promise<void> => {
        await Promise.all(Array.from(new Set(ids), load))
    }

    // the plugins realizing these box names: a device box or one of a plugin's other box types
    export const idsOf = (names: Iterable<string>): ReadonlyArray<string> =>
        Array.from(new Set(Array.from(names).flatMap(name => PluginPackages.byBoxName(name).mapOr(({manifest}) => [manifest.id], []))))

    // the plugins of a serialized box graph (a project's graph, a preset without its header, a script's result)
    export const ensureForGraph = (graph: ArrayBufferLike): Promise<void> =>
        ensure(idsOf(GraphBytes.entries(graph).map(({name}) => name)))

    // a plugin installed again from a newer file loads again
    export const forget = (id: string): void => {
        loads.delete(id)
        done.delete(id)
    }
}
