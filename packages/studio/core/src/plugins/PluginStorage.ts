import {isDefined, Notifier, Observer, Option, Optional, panic, Subscription, tryCatch, UUID} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {PluginBindings, PluginManifests} from "@opendaw/studio-adapters"
import {Workers} from "../Workers"
import {PluginPackage} from "./PluginPackage"
import {PluginPackages} from "./PluginPackages"
import {TimedCatalog} from "../cloud/TimedCatalog"
import {OpfsQuota} from "../OpfsQuota"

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
    // the file wins, another tab may have written it, except for the ids `rebound` here
    const writeBindings = async (rebound: ReadonlyArray<string> = []): Promise<void> => {
        const known = PluginBindings.all()
        const written = await readBindings()
        const changed = Array.from(known).filter(([id, build]) => written[id] !== build && (rebound.includes(id) || !isDefined(written[id])))
        if (changed.length === 0) {return}
        await Workers.Opfs.write(BindingsPath, new TextEncoder().encode(JSON.stringify({...written, ...Object.fromEntries(changed)})))
    }

    // the names whose version is on this device no more stand for the newest one
    const rebindLost = async (ids: Iterable<string>): Promise<void> => {
        const rebound: Array<string> = []
        for (const id of ids) {
            const bound = PluginBindings.buildOf(id)
            if (bound.isEmpty() || !await Workers.Opfs.exists(pathOf(id)) || await isKept({id, build: bound.unwrap("bound")})) {continue}
            const newest = await Promises.tryCatch(contentIdOf(id))
            if (newest.status === "rejected") {continue}
            PluginBindings.rebind(id, newest.value)
            rebound.push(id)
        }
        await writeBindings(rebound)
    }

    const readBindings = async (): Promise<Record<string, UUID.String>> => {
        const bytes = await Promises.tryCatch(Workers.Opfs.read(BindingsPath))
        return bytes.status === "rejected" ? {} : parseBindings(new TextDecoder().decode(bytes.value))
    }

    const parseBindings = (text: string): Record<string, UUID.String> => {
        const parsed = tryCatch(() => JSON.parse(text))
        return parsed.status === "failure" ? {} : Object.fromEntries(Object.entries(Object(parsed.value))
            .flatMap(([id, build]): ReadonlyArray<[string, UUID.String]> =>
                typeof build === "string" && UUID.validateString(build) ? [[id, build]] : []))
    }

    // takes over what another device recorded for ids unknown here, returns the record for the backup: what stands there stays
    export const adoptBindings = async (text: string): Promise<Record<string, UUID.String>> => {
        const received = parseBindings(text)
        Object.entries(received).forEach(([id, build]) => PluginBindings.bind(id, build))
        await writeBindings()
        return {...received, ...await readBindings(), ...received}
    }

    const store = async (id: string, archive: ArrayBuffer, time: number): Promise<void> => {
        const build = await PluginPackages.buildOf(archive)
        const replaced = await Workers.Opfs.exists(pathOf(id)) ? await Promises.tryCatch(read(id)) : undefined
        const previous = replaced?.status === "resolved" ? Option.wrap(replaced.value) : Option.None
        const older = previous.nonEmpty() ? await PluginPackages.buildOf(previous.unwrap("previous")) : build
        if (older !== build) {await writeBuild(older, previous.unwrap("previous"), Date.now())}
        const written = await Promises.tryCatch(writeFile(pathOf(id), archive, previous))
        contentIds.delete(id)
        if (written.status === "rejected") {
            if (older !== build) {await deleteBuild(older)}
            throw written.error
        }
        await writeStoredAt(id, time)
        if (await Workers.Opfs.exists(buildPathOf(build))) {await deleteBuild(build)}
        await rebindLost([id])
        changes.notify()
    }

    // a write that does not fit leaves what was there before, not an empty file
    const writeFile = (path: string, archive: ArrayBuffer, previous: Option<ArrayBuffer> = Option.None): Promise<void> =>
        OpfsQuota.retry(path, () => Workers.Opfs.write(path, new Uint8Array(archive)), () => previous.match({
            none: () => Workers.Opfs.delete(path),
            some: bytes => Workers.Opfs.write(path, new Uint8Array(bytes))
        }))

    const writeBuild = async (build: UUID.String, archive: ArrayBuffer, time: number): Promise<void> => {
        await writeFile(buildPathOf(build), archive)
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

    // keeps the archive for the next start without installing it
    export const keep = (id: string, archive: ArrayBuffer, time: number = Date.now()): Promise<void> => store(id, archive, time)

    // whether new devices can have the plugin after the next start
    export const isInstalled = (id: string): Promise<boolean> => Workers.Opfs.exists(pathOf(id))

    // installs and keeps a version a project uses, the newest version stays the one of new devices and a removed plugin removed
    export const installBuild = async (archive: ArrayBuffer, time: number = Date.now()): Promise<PluginPackage> => {
        const {id} = await PluginPackages.manifestOf(archive)
        const build = await PluginPackages.buildOf(archive)
        // kept as the newest version, an app that restores nothing at its start has it from here
        if (PluginPackages.byId(id).isEmpty() && await isNewest({id, build})) {return PluginPackages.install(archive)}
        const known = PluginPackages.byId(id).nonEmpty() || await isInstalled(id) || await Workers.Opfs.exists(buildPathOf(build))
            || isDefined((await tombstones())[id])
        return known ? installBeside(archive, time) : (await install(archive, time)).plugin
    }

    // never the version of new devices, for a project alone. A damaged file is replaced
    export const installBeside = async (archive: ArrayBuffer, time: number = Date.now()): Promise<PluginPackage> => {
        const {id} = await PluginPackages.manifestOf(archive)
        const build = await PluginPackages.buildOf(archive)
        const plugin = await PluginPackages.install(archive, false, false)
        if (await isIntact({id, build})) {return plugin}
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

    // read at the storage time of the file, another tab may replace it
    const contentIds: Map<string, { readonly time: Optional<number>, readonly computed: Promise<UUID.String> }> = new Map()

    // the content address (UUID.sha256) of the kept .odplug, the id the openDAW Community lists the same file under
    export const contentIdOf = async (id: string): Promise<UUID.String> => {
        const time: Optional<number> = (await TimedCatalog.read(StoredAtPath))[id]
        const known = contentIds.get(id)
        if (isDefined(known) && known.time === time) {return known.computed}
        const computed = read(id).then(PluginPackages.buildOf)
        contentIds.set(id, {time, computed})
        computed.catch(() => {if (contentIds.get(id)?.computed === computed) {contentIds.delete(id)}})
        return computed
    }

    const isNewest = async ({id, build}: Version): Promise<boolean> => {
        if (!await Workers.Opfs.exists(pathOf(id))) {return false}
        const contentId = await Promises.tryCatch(contentIdOf(id))
        return contentId.status === "resolved" && contentId.value === build
    }

    // whether a file of the version is there at the next start
    const isKept = async (version: Version): Promise<boolean> =>
        await Workers.Opfs.exists(buildPathOf(version.build)) || await isNewest(version)

    // whether the kept file is the version, not a damaged one
    export const isIntact = async (version: Version): Promise<boolean> => {
        if (await isNewest(version)) {return true}
        if (!await Workers.Opfs.exists(buildPathOf(version.build))) {return false}
        const build = await Promises.tryCatch(readBuild(version.build).then(PluginPackages.buildOf))
        return build.status === "resolved" && build.value === version.build
    }

    // whether this device has the .odplug of a version
    export const holds = async (version: Version): Promise<boolean> => unkept.has(keyOf(version)) || await isKept(version)

    // the plugin whose newest version is this build
    const newestOfBuild = async (build: UUID.String): Promise<Option<Version>> => {
        for (const id of (await storedAt()).keys()) {if (await isNewest({id, build})) {return Option.wrap({id, build})}}
        return Option.None
    }

    export const isNewestBuild = async (build: UUID.String): Promise<boolean> => (await newestOfBuild(build)).nonEmpty()

    export const readVersion = async (version: Version): Promise<ArrayBuffer> => {
        const remembered = unkept.get(keyOf(version))
        if (isDefined(remembered)) {return remembered}
        if (await isNewest(version)) {
            const newest = await read(version.id)
            // another tab may have replaced it since
            if (await PluginPackages.buildOf(newest) === version.build) {return newest}
        }
        return readBuild(version.build)
    }

    // every plugin `readLoaded` has an .odplug of
    export const readableIds = async (): Promise<ReadonlyArray<string>> =>
        Array.from(new Set([...(await storedAt()).keys(), ...Array.from(unkept.keys(), key => key.split(":")[0])]))

    // the .odplug of the version that runs in this session, else the kept one
    export const readLoaded = (id: string): Promise<ArrayBuffer> => {
        const build = PluginPackages.anyById(id).unwrapOrUndefined()?.manifest.build
        return isDefined(build) ? readVersion({id, build}).catch(() => read(id)) : read(id)
    }

    // the version a peer asks for by its build
    export const versionOfBuild = async (build: UUID.String): Promise<Option<Version>> => {
        const remembered = Array.from(unkept.keys()).find(key => key.endsWith(`:${build}`))
        if (isDefined(remembered)) {return Option.wrap({id: remembered.slice(0, -build.length - 1), build})}
        const newest = await newestOfBuild(build)
        if (newest.nonEmpty()) {return newest}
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

    // for a removal that happened on another device while projects here use the version: it stays for them alone
    export const discardForNewDevices = async (id: string): Promise<void> => {
        const archive = await read(id)
        await writeBuild(await PluginPackages.buildOf(archive), archive, Date.now())
        await discard(id)
    }

    // an older version no project needs any more, the backup removes it everywhere
    export const removeBuild = async (build: UUID.String): Promise<void> => {
        await discardBuild(build)
        await writeBuildTombstones(TimedCatalog.merge(await buildTombstones(), {[build]: Date.now()}))
    }

    // a kept version by its build, whichever file holds it
    export const removeVersion = async (build: string): Promise<void> => {
        if (!UUID.validateString(build)) {return panic(`${build} is no build`)}
        const newest = await newestOfBuild(build)
        if (newest.nonEmpty()) {return remove(newest.unwrap("newest").id)}
        return await Workers.Opfs.exists(buildPathOf(build)) ? removeBuild(build) : panic(`no plugin has the build ${build}`)
    }

    // a version another device deleted stays for what uses it here, for the backup it was stored now
    export const keepBuild = async (build: UUID.String): Promise<number> => {
        const time = Date.now()
        await TimedCatalog.write(BuildsStoredAtPath, {...Object.fromEntries(await buildsStoredAt()), [build]: time})
        return time
    }

    export const discardBuild = async (build: UUID.String): Promise<void> => {
        const archive = await Promises.tryCatch(readBuild(build))
        const manifest = await Promises.tryCatch(archive.status === "resolved" ? PluginPackages.manifestOf(archive.value) : Promise.reject(archive.error))
        if (archive.status === "resolved" && manifest.status === "resolved") {
            unkept.set(keyOf({id: manifest.value.id, build}), archive.value)
        }
        await deleteBuild(build)
        await rebindLost(Array.from(PluginBindings.all()).flatMap(([id, bound]) => bound === build ? [id] : []))
        changes.notify()
    }

    export const tombstones = (): Promise<TimedCatalog.Tombstones> => TimedCatalog.read(TombstonesPath)

    export const writeTombstones = (value: TimedCatalog.Tombstones): Promise<void> => TimedCatalog.write(TombstonesPath, value)

    export const buildTombstones = (): Promise<TimedCatalog.Tombstones> => TimedCatalog.read(BuildTombstonesPath)

    export const writeBuildTombstones = (value: TimedCatalog.Tombstones): Promise<void> => TimedCatalog.write(BuildTombstonesPath, value)

    // an older version from the backup, installed when a project needs it, a file that is another one is refused
    export const receiveBuild = async (build: UUID.String, archive: ArrayBuffer, time: number): Promise<void> => {
        if (await PluginPackages.buildOf(archive) !== build) {return panic("the file does not match its content address")}
        if (await isNewestBuild(build)) {return}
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
