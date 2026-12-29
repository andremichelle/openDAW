import {isDefined, Notifier, Observer, Option, Optional, Subscription, UUID} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {Workers} from "../Workers"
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

    // the archives of loaded plugins whose kept file is another version or gone
    const replaced: Map<string, ArrayBuffer> = new Map()

    const store = async (id: string, archive: ArrayBuffer, time: number): Promise<void> => {
        await Workers.Opfs.write(pathOf(id), new Uint8Array(archive))
        contentIds.delete(id)
        await writeStoredAt(id, time)
        changes.notify()
    }

    // keeps the archive under its id without installing it, a session keeps the version it started with
    export const keep = async (id: string, archive: ArrayBuffer, time: number = Date.now()): Promise<void> => {
        await rememberLoaded(id)
        await store(id, archive, time)
    }

    const rememberLoaded = async (id: string): Promise<void> => {
        if (PluginPackages.byId(id).isEmpty() || replaced.has(id) || !await Workers.Opfs.exists(pathOf(id))) {return}
        const {status, value, error} = await Promises.tryCatch(read(id))
        if (status === "resolved") {replaced.set(id, value)} else {console.warn(`The .odplug of ${id} could not be read`, error)}
    }

    // installs the archive and keeps it, a plugin that neither installs now nor at the next start is not kept
    export const install = async (archive: ArrayBuffer, time: number = Date.now()): Promise<PluginPackages.Installation> => {
        const installation = await PluginPackages.tryInstall(archive)
        const {id, name} = installation.type === "installed" ? installation.plugin.manifest : installation.manifest
        // until it is kept
        if (installation.type === "installed") {replaced.set(id, archive)}
        const kept = await Promises.tryCatch(installation.type === "installed" ? store(id, archive, time) : keep(id, archive, time))
        if (kept.status === "rejected") {
            const state = installation.type === "installed" ? "is installed for this session but" : "was downloaded but"
            throw new Error(`${name} ${state} could not be kept (${String(kept.error)})`)
        }
        if (installation.type === "installed") {replaced.delete(id)}
        return installation
    }

    // the kept .odplug, the version of the next start
    export const read = (id: string): Promise<ArrayBuffer> => Workers.Opfs.read(pathOf(id)).then(bytes => bytes.slice().buffer)

    const contentIds: Map<string, Promise<UUID.String>> = new Map()

    // the content address (UUID.sha256) of the kept .odplug, the id the openDAW Community lists the same file under
    export const contentIdOf = (id: string): Promise<UUID.String> => {
        const known = contentIds.get(id)
        if (isDefined(known)) {return known}
        const computed = read(id).then(UUID.sha256).then(UUID.toString)
        contentIds.set(id, computed)
        computed.catch(() => {if (contentIds.get(id) === computed) {contentIds.delete(id)}})
        return computed
    }

    // every plugin `readLoaded` has an .odplug of
    export const readableIds = async (): Promise<ReadonlyArray<string>> =>
        Array.from(new Set([...(await storedAt()).keys(), ...replaced.keys()]))

    // the .odplug this session runs, the one that fits its projects
    export const readLoaded = (id: string): Promise<ArrayBuffer> =>
        Option.wrap(replaced.get(id)).match({none: () => read(id), some: archive => Promise.resolve(archive)})

    // the plugin stays in this session, the next start does not install it, the backup removes it everywhere
    export const remove = async (id: string): Promise<void> => {
        await discard(id)
        await writeTombstones(TimedCatalog.merge(await tombstones(), {[id]: Date.now()}))
    }

    // drops the kept file only, for a removal that happened on another device
    export const discard = async (id: string): Promise<void> => {
        await rememberLoaded(id)
        await Workers.Opfs.delete(pathOf(id))
        contentIds.delete(id)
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
