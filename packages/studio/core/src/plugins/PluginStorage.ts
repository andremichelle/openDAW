import {isDefined, Notifier, Observer, Option, Optional, panic, Subscription, tryCatch, UUID} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {PluginBindings, PluginManifests} from "@opendaw/studio-adapters"
import {Workers} from "../Workers"
import {PluginPackage} from "./PluginPackage"
import {PluginPackages} from "./PluginPackages"
import {TimedCatalog} from "../cloud/TimedCatalog"

// plugins installed from an .odplug live in OPFS `plugins/<id>.odplug` and are installed again at the next start,
// the older versions projects use in `plugins/builds/<build>.odplug`
export namespace PluginStorage {
    export const Folder = "plugins"
    export const BuildsFolder = `${Folder}/builds`
    export const Extension = ".odplug"
    export const StoredAtPath = `${Folder}/stored-at.json`
    export const TombstonesPath = `${Folder}/tombstones.json`
    export const BuildsStoredAtPath = `${BuildsFolder}/stored-at.json`
    export const BuildTombstonesPath = `${BuildsFolder}/tombstones.json`
    export const BindingsPath = `${Folder}/unversioned.json`

    export type Failure = { readonly file: string, readonly reason: unknown }

    // a kept version: its plugin's id and its build
    export type Version = { readonly id: string, readonly build: UUID.String }

    const pathOf = (id: string): string => `${Folder}/${id}${Extension}`
    const buildPathOf = (build: UUID.String): string => `${BuildsFolder}/${build}${Extension}`
    const changes: Notifier<void> = new Notifier()

    // notified after a plugin was kept or removed
    export const subscribe = (observer: Observer<void>): Subscription => changes.subscribe(observer)

    const listIn = async (folder: string): Promise<ReadonlyArray<string>> => {
        if (!await Workers.Opfs.exists(folder)) {return []}
        const entries = await Workers.Opfs.list(folder)
        return entries.filter(({kind, name}) => kind === "file" && name.endsWith(Extension) && !name.includes("/")).map(({name}) => name)
    }

    // the files of the newest versions
    export const list = (): Promise<ReadonlyArray<string>> => listIn(Folder)

    const timesOf = async (folder: string, path: string): Promise<Map<string, number>> => {
        const times = await TimedCatalog.read(path)
        return new Map((await listIn(folder)).map(file => {
            const id = file.slice(0, -Extension.length)
            return [id, times[id] ?? 0]
        }))
    }

    // the storage time of every kept plugin, one kept before storage times existed counts as stored at 0
    export const storedAt = (): Promise<Map<string, number>> => timesOf(Folder, StoredAtPath)

    // the storage time of every older version by its build
    export const buildsStoredAt = (): Promise<Map<string, number>> => timesOf(BuildsFolder, BuildsStoredAtPath)

    const writeStoredAt = async (id: string, time: Optional<number>): Promise<void> => {
        const times = Object.fromEntries(await storedAt())
        if (isDefined(time)) {times[id] = time} else {delete times[id]}
        await TimedCatalog.write(StoredAtPath, times)
    }

    // the archives this session installed whose file is gone or was never kept, by PluginManifests.keyOf
    const unkept: Map<string, ArrayBuffer> = new Map()

    const keyOf = ({id, build}: Version): string => `${id}:${build}`

    // which build the names without one stand for, once recorded it stays when a newer version is installed
    const writeBindings = async (): Promise<void> => {
        const known = Object.fromEntries(PluginBindings.all())
        const written = await readBindings()
        if (Object.keys(known).every(id => isDefined(written[id]))) {return}
        await Workers.Opfs.write(BindingsPath, new TextEncoder().encode(JSON.stringify({...known, ...written})))
    }

    const readBindings = async (): Promise<Record<string, UUID.String>> => {
        const text = await Promises.tryCatch(Workers.Opfs.read(BindingsPath))
        if (text.status === "rejected") {return {}}
        const parsed = tryCatch(() => JSON.parse(new TextDecoder().decode(text.value)))
        return parsed.status === "failure" ? {} : Object.fromEntries(Object.entries(Object(parsed.value))
            .flatMap(([id, build]): ReadonlyArray<[string, UUID.String]> =>
                typeof build === "string" && UUID.validateString(build) ? [[id, build]] : []))
    }

    const store = async (id: string, archive: ArrayBuffer, time: number): Promise<void> => {
        const build = await PluginPackages.buildOf(archive)
        if (await Workers.Opfs.exists(pathOf(id))) {
            const current = await Promises.tryCatch(contentIdOf(id))
            if (current.status === "resolved" && current.value !== build) {await writeBuild(current.value, await read(id), time)}
        }
        await Workers.Opfs.write(pathOf(id), new Uint8Array(archive))
        contentIds.delete(id)
        await writeStoredAt(id, time)
        if (await Workers.Opfs.exists(buildPathOf(build))) {await deleteBuild(build)}
        await writeBindings()
        changes.notify()
    }

    const writeBuild = async (build: UUID.String, archive: ArrayBuffer, time: number): Promise<void> => {
        await Workers.Opfs.write(buildPathOf(build), new Uint8Array(archive))
        await TimedCatalog.write(BuildsStoredAtPath, {...Object.fromEntries(await buildsStoredAt()), [build]: time})
    }

    const deleteBuild = async (build: UUID.String): Promise<void> => {
        await Workers.Opfs.delete(buildPathOf(build))
        await TimedCatalog.write(BuildsStoredAtPath, Object.fromEntries(await buildsStoredAt()))
    }

    // installs the archive as the plugin's newest version and keeps it, the version it replaces stays for its projects
    export const install = async (archive: ArrayBuffer, time: number = Date.now()): Promise<PluginPackages.Installation> => {
        const plugin = await PluginPackages.install(archive)
        await keepOrRemember(plugin, archive, store(plugin.manifest.id, archive, time))
        return {type: "installed", plugin}
    }

    // installs and keeps a version a project uses, the newest version stays the one of new devices
    export const installBuild = async (archive: ArrayBuffer, time: number = Date.now()): Promise<PluginPackage> => {
        const {id} = await PluginPackages.manifestOf(archive)
        if (PluginPackages.byId(id).isEmpty()) {return (await install(archive, time)).plugin}
        const plugin = await PluginPackages.install(archive, false, false)
        const build = await PluginPackages.buildOf(archive)
        if (await holds({id, build})) {return plugin}
        await keepOrRemember(plugin, archive, writeBuild(build, archive, time).then(() => changes.notify()))
        return plugin
    }

    const keepOrRemember = async ({manifest}: PluginPackage, archive: ArrayBuffer, keeping: Promise<void>): Promise<void> => {
        const kept = await Promises.tryCatch(keeping)
        if (kept.status === "resolved") {
            unkept.delete(PluginManifests.keyOf(manifest))
            return
        }
        unkept.set(PluginManifests.keyOf(manifest), archive)
        throw new Error(`${manifest.name} is installed for this session but could not be kept (${String(kept.error)})`)
    }

    // the kept .odplug of the newest version
    export const read = (id: string): Promise<ArrayBuffer> => Workers.Opfs.read(pathOf(id)).then(bytes => bytes.slice().buffer)

    const contentIds: Map<string, Promise<UUID.String>> = new Map()

    // the content address (UUID.sha256) of the kept .odplug, the id the openDAW Community lists the same file under
    export const contentIdOf = (id: string): Promise<UUID.String> => {
        const known = contentIds.get(id)
        if (isDefined(known)) {return known}
        const computed = read(id).then(PluginPackages.buildOf)
        contentIds.set(id, computed)
        computed.catch(() => {if (contentIds.get(id) === computed) {contentIds.delete(id)}})
        return computed
    }

    const isNewest = async ({id, build}: Version): Promise<boolean> => {
        if (!await Workers.Opfs.exists(pathOf(id))) {return false}
        const contentId = await Promises.tryCatch(contentIdOf(id))
        return contentId.status === "resolved" && contentId.value === build
    }

    // whether this device has the .odplug of a version
    export const holds = async (version: Version): Promise<boolean> => unkept.has(keyOf(version))
        || await Workers.Opfs.exists(buildPathOf(version.build)) || await isNewest(version)

    export const readVersion = async (version: Version): Promise<ArrayBuffer> => {
        const remembered = unkept.get(keyOf(version))
        if (isDefined(remembered)) {return remembered}
        return await isNewest(version) ? read(version.id)
            : Workers.Opfs.read(buildPathOf(version.build)).then(bytes => bytes.slice().buffer)
    }

    // the version a peer asks for by its build
    export const versionOfBuild = async (build: UUID.String): Promise<Option<Version>> => {
        const remembered = Array.from(unkept.keys()).find(key => key.endsWith(`:${build}`))
        if (isDefined(remembered)) {return Option.wrap({id: remembered.slice(0, -build.length - 1), build})}
        for (const id of (await storedAt()).keys()) {if (await isNewest({id, build})) {return Option.wrap({id, build})}}
        if (!await Workers.Opfs.exists(buildPathOf(build))) {return Option.None}
        const {id} = await PluginPackages.manifestOf((await Workers.Opfs.read(buildPathOf(build))).slice().buffer)
        return Option.wrap({id, build})
    }

    // the plugin stays in this session, the next start does not install it, the backup removes it everywhere
    export const remove = async (id: string): Promise<void> => {
        await discard(id)
        await writeTombstones(TimedCatalog.merge(await tombstones(), {[id]: Date.now()}))
    }

    // drops the kept file only, for a removal that happened on another device
    export const discard = async (id: string): Promise<void> => {
        const archive = await Promises.tryCatch(read(id))
        if (archive.status === "resolved") {
            unkept.set(keyOf({id, build: await PluginPackages.buildOf(archive.value)}), archive.value)
        } else {
            console.warn(`The .odplug of ${id} could not be read`, archive.error)
        }
        await Workers.Opfs.delete(pathOf(id))
        contentIds.delete(id)
        await writeStoredAt(id, undefined)
        changes.notify()
    }

    // an older version no project needs any more, the backup removes it everywhere
    export const removeBuild = async (build: UUID.String): Promise<void> => {
        await discardBuild(build)
        await writeBuildTombstones(TimedCatalog.merge(await buildTombstones(), {[build]: Date.now()}))
    }

    // a kept version by its build, whichever file holds it
    export const removeVersion = async (build: string): Promise<void> => {
        if (!UUID.validateString(build)) {return panic(`${build} is no build`)}
        const {id} = (await versionOfBuild(build)).unwrap(`no plugin has the build ${build}`)
        return await isNewest({id, build}) ? remove(id) : removeBuild(build)
    }

    export const discardBuild = async (build: UUID.String): Promise<void> => {
        await deleteBuild(build)
        changes.notify()
    }

    export const tombstones = (): Promise<TimedCatalog.Tombstones> => TimedCatalog.read(TombstonesPath)

    export const writeTombstones = (value: TimedCatalog.Tombstones): Promise<void> => TimedCatalog.write(TombstonesPath, value)

    export const buildTombstones = (): Promise<TimedCatalog.Tombstones> => TimedCatalog.read(BuildTombstonesPath)

    export const writeBuildTombstones = (value: TimedCatalog.Tombstones): Promise<void> => TimedCatalog.write(BuildTombstonesPath, value)

    // an older version from the backup, installed when a project needs it, a file that is another one is refused
    export const receiveBuild = async (build: UUID.String, archive: ArrayBuffer, time: number): Promise<void> => {
        if (await PluginPackages.buildOf(archive) !== build) {return panic("the file does not match its content address")}
        await writeBuild(build, archive, time)
        changes.notify()
    }

    export const readBuild = (build: UUID.String): Promise<ArrayBuffer> =>
        Workers.Opfs.read(buildPathOf(build)).then(bytes => bytes.slice().buffer)

    // every newest version, the ones that fail are returned and stay kept; an older one installs when a project needs it
    export const restore = async (): Promise<ReadonlyArray<Failure>> => {
        Object.entries(await readBindings()).forEach(([id, build]) => PluginBindings.bind(id, build))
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
        const recorded = await Promises.tryCatch(writeBindings())
        if (recorded.status === "rejected") {console.warn("The versions of the installed plugins could not be recorded", recorded.error)}
        return failures
    }
}
