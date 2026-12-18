import {isDefined, Notifier, Observer, Optional, Subscription} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {Workers} from "../Workers"
import {PluginManifest} from "@opendaw/studio-adapters"
import {PluginPackage} from "./PluginPackage"
import {PluginPackages} from "./PluginPackages"
import {TimedCatalog} from "../cloud/TimedCatalog"

// plugins installed from an .odplug live in OPFS `plugins/<id>.odplug` and are installed again at the next start
export namespace PluginStorage {
    export const Folder = "plugins"
    export const Extension = ".odplug"
    export const StoredAtPath = `${Folder}/stored-at.json`
    export const TombstonesPath = `${Folder}/tombstones.json`

    export type Failure = { readonly file: string, readonly reason: unknown }

    const pathOf = (id: string): string => `${Folder}/${id}${Extension}`
    const changes: Notifier<void> = new Notifier()

    // notified after a plugin was kept or removed
    export const subscribe = (observer: Observer<void>): Subscription => changes.subscribe(observer)

    export const list = async (): Promise<ReadonlyArray<string>> => {
        if (!await Workers.Opfs.exists(Folder)) {return []}
        const entries = await Workers.Opfs.list(Folder)
        return entries.filter(({kind, name}) => kind === "file" && name.endsWith(Extension)).map(({name}) => name)
    }

    // the storage time of every kept plugin, one kept before storage times existed counts as stored at 0
    export const storedAt = async (): Promise<Map<string, number>> => {
        const times = await TimedCatalog.read(StoredAtPath)
        return new Map((await list()).map(file => {
            const id = file.slice(0, -Extension.length)
            return [id, times[id] ?? 0]
        }))
    }

    const writeStoredAt = async (id: string, time: Optional<number>): Promise<void> => {
        const times = Object.fromEntries(await storedAt())
        if (isDefined(time)) {times[id] = time} else {delete times[id]}
        await Workers.Opfs.write(StoredAtPath, new TextEncoder().encode(JSON.stringify(times)))
    }

    // keeps the archive under its id without installing it, a session keeps the version it started with
    export const keep = async (id: string, archive: ArrayBuffer, time: number = Date.now()): Promise<void> => {
        await Workers.Opfs.write(pathOf(id), new Uint8Array(archive))
        await writeStoredAt(id, time)
        changes.notify()
    }

    // installs the archive and keeps it, a plugin that does not install is not kept
    export const install = async (archive: ArrayBuffer, time: number = Date.now()): Promise<PluginPackage> => {
        const plugin = await PluginPackages.install(archive)
        const kept = await Promises.tryCatch(keep(plugin.manifest.id, archive, time))
        if (kept.status === "rejected") {
            throw new Error(`${plugin.manifest.name} is installed for this session but could not be kept (${String(kept.error)})`)
        }
        return plugin
    }

    export type Update =
        | { readonly kind: "installed", readonly plugin: PluginPackage }
        | { readonly kind: "on-reload", readonly manifest: PluginManifest }

    // installs like `install`, a version whose box schemas differ from the loaded ones is kept and installs at the next start
    export const update = async (archive: ArrayBuffer, time: number = Date.now()): Promise<Update> => {
        const manifest = await PluginPackages.verify(archive)
        if (!PluginPackages.needsReload(manifest)) {
            return {kind: "installed", plugin: await install(archive, time)}
        }
        await keep(manifest.id, archive, time)
        return {kind: "on-reload", manifest}
    }

    // the kept .odplug of an installed plugin
    export const read = (id: string): Promise<ArrayBuffer> => Workers.Opfs.read(pathOf(id)).then(bytes => bytes.slice().buffer)

    // the plugin stays in this session, the next start does not install it, the backup removes it everywhere
    export const remove = async (id: string): Promise<void> => {
        await discard(id)
        await writeTombstones(TimedCatalog.merge(await tombstones(), {[id]: Date.now()}))
    }

    // drops the kept file only, for a removal that happened on another device
    export const discard = async (id: string): Promise<void> => {
        await Workers.Opfs.delete(pathOf(id))
        await writeStoredAt(id, undefined)
        changes.notify()
    }

    export const tombstones = (): Promise<TimedCatalog.Tombstones> => TimedCatalog.read(TombstonesPath)

    export const writeTombstones = (value: TimedCatalog.Tombstones): Promise<void> => TimedCatalog.write(TombstonesPath, value)

    // every kept plugin, the ones that fail are returned and stay kept
    export const restore = async (): Promise<ReadonlyArray<Failure>> => {
        const failures: Array<Failure> = []
        for (const file of await list()) {
            const restored = await Promises.tryCatch(Workers.Opfs.read(`${Folder}/${file}`)
                .then(bytes => PluginPackages.install(bytes.slice().buffer)))
            if (restored.status === "rejected") {
                failures.push({file, reason: restored.error})
            } else if (`${restored.value.manifest.id}${Extension}` !== file) {
                failures.push({file, reason: new Error(`it holds the plugin ${restored.value.manifest.id}`)})
            }
        }
        return failures
    }
}
