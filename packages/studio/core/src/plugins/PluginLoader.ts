import * as LibStd from "@opendaw/lib-std"
import {Errors, Func, int, isDefined, Notifier, Observer, Option, panic, Subscription, Terminable, tryCatch} from "@opendaw/lib-std"
import {BoxGraph, GraphBytes} from "@opendaw/lib-box"
import {BoxIO} from "@opendaw/studio-boxes"
import {PluginManifest, PluginManifests, PluginMigrations, PluginModules, PluginResolver} from "@opendaw/studio-adapters"
import {PluginSandbox} from "./PluginSandbox"
import {PluginPackage} from "./PluginPackage"
import {PluginPackages} from "./PluginPackages"
import {PluginPresetFiles} from "./PluginPresetFiles"

export type PluginLoadStep = Func<PluginPackage, Promise<void>>

// a plugin loads once per session, when it first appears in an action, and the action waits for it
export namespace PluginLoader {
    // a stock plugin's migrate.js runs in the page, one from a file in its sandbox
    const installMigrations: PluginLoadStep = ({manifest: {id, boxType, boxes, migrate}, url}) => {
        if (!isDefined(migrate)) {return Promise.resolve()}
        const boxTypes = [boxType, ...(boxes ?? []).map(({class: {name}}) => name)]
        if (!PluginPackages.isStock(id)) {
            return fetch(url(migrate))
                .then(response => response.ok ? response.text() : Promise.reject(new Error(`${url(migrate)}: ${response.status}`)))
                .then(code => {
                    const {runner, release} = PluginSandbox.migrations(id, code)
                    PluginMigrations.installSandboxed(boxTypes, runner, release)
                })
        }
        return PluginModules.load(url(migrate), new Map([["@opendaw/lib-std", LibStd]]), source => import(/* @vite-ignore */ source))
            .then(module => PluginMigrations.isModule(module)
                ? PluginMigrations.install(boxTypes, module)
                : panic(`${url(migrate)} exports no migrations`))
    }
    const steps: Array<PluginLoadStep> = [installMigrations, plugin => PluginPresetFiles.read(plugin)]
    const loads: Map<string, Promise<PluginPackage>> = new Map()
    const done: Set<string> = new Set()
    const installs: Map<string, int> = new Map()
    const notifier: Notifier<string> = new Notifier()

    export const addStep = (step: PluginLoadStep): Terminable => {
        steps.push(step)
        return {terminate: () => {
            const index = steps.indexOf(step)
            if (index >= 0) {steps.splice(index, 1)}
        }}
    }

    // a lost connection is a warning for the user, the next load tries again
    export const connectionLost = ({manifest: {name}}: PluginPackage, reason: unknown): never => {
        if (Errors.isNetwork(reason)) {return Errors.warn(`Could not load the plugin ${name}. Check your connection and try again.`)}
        throw reason
    }

    const keyOf = (id: string): string => PluginPackages.anyById(id).mapOr(({manifest}) => PluginManifests.keyOf(manifest), id)

    export const isLoaded = (id: string): boolean => done.has(keyOf(id))

    // notified with the id of every plugin whose load ended
    export const subscribe = (observer: Observer<string>): Subscription => notifier.subscribe(observer)

    // the newest version of the plugin with this id or the one with this key, loaded once; a failed load is tried again by the next call
    export const load = (pluginId: string): Promise<PluginPackage> => {
        const id = keyOf(pluginId)
        const existing = loads.get(id)
        if (isDefined(existing)) {return existing}
        const install = installs.get(id) ?? 0
        const promise = PluginPackages.byId(id).match({
            none: () => Promise.reject(new Error(`No plugin '${id}' is known`)),
            some: async (plugin: PluginPackage): Promise<PluginPackage> => {
                for (const step of [...steps]) {await step(plugin).catch(reason => connectionLost(plugin, reason))}
                if ((installs.get(id) ?? 0) !== install) {return plugin}
                done.add(id)
                notifier.notify(plugin.manifest.id)
                return plugin
            }
        })
        loads.set(id, promise)
        promise.catch(() => {if (loads.get(id) === promise) {loads.delete(id)}})
        return promise
    }

    export const ensure = async (ids: Iterable<string>): Promise<void> => {
        await Promise.all(Array.from(new Set(ids), load))
    }

    const manifestsOf = (names: Iterable<string>): ReadonlyArray<PluginManifest> =>
        Array.from(names).flatMap(name => PluginPackages.byBoxName(name).mapOr(({manifest}) => [manifest], []))

    // the plugins realizing these box names: a device box or one of a plugin's other box types
    export const idsOf = (names: Iterable<string>): ReadonlyArray<string> => Array.from(new Set(manifestsOf(names).map(({id}) => id)))

    // the keys (PluginManifests.keyOf) of the versions realizing these box names
    export const keysOf = (names: Iterable<string>): ReadonlyArray<string> => Array.from(new Set(manifestsOf(names).map(PluginManifests.keyOf)))

    // the plugins of a serialized box graph (a project's graph, a preset without its header, a script's result)
    export const ensureForGraph = async (graph: ArrayBufferLike): Promise<void> => {
        const names = GraphBytes.entries(graph).map(({name}) => PluginResolver.nameHere(name))
        await ensure(keysOf(names))
        if (names.some(name => PluginMigrations.isSandboxed(name))) {await prepareGraph(graph)}
    }

    // the sandboxed migrations asked about the boxes of a serialized graph, before a synchronous decode migrates it
    const prepareGraph = async (bytes: ArrayBufferLike): Promise<void> => {
        const graph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        const decoded = tryCatch(() => {
            graph.fromArrayBuffer(PluginResolver.resolveOffline(bytes), false)
        })
        if (decoded.status === "failure") {return}
        await PluginMigrations.prepare(graph)
    }

    // a plugin installed again from a newer file loads again
    export const forget = (id: string): void => {
        installs.set(id, (installs.get(id) ?? 0) + 1)
        loads.delete(id)
        done.delete(id)
    }
}
