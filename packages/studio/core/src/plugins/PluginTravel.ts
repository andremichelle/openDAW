import {Errors, Func, isDefined, Option, Optional, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {PluginBindings, PluginBoxNames, PluginManifest, PluginResolver} from "@opendaw/studio-adapters"
import {PluginLoader} from "./PluginLoader"
import {PluginPackages} from "./PluginPackages"
import {PluginStorage} from "./PluginStorage"
import {PluginUpdates} from "./PluginUpdates"
import {Promises} from "@opendaw/lib-runtime"

// plugins installed from an .odplug go wherever a project goes, stock plugins ship with openDAW
export namespace PluginTravel {
    export type Arrival = { readonly archive: ArrayBuffer, readonly manifest: PluginManifest, readonly build: UUID.String }

    // a version and its .odplug, None when this device has no file of it
    export type Carried = { readonly version: PluginStorage.Version, readonly archive: Option<ArrayBuffer> }

    // the ids of the installed plugins the box names belong to
    export const usedBy = (names: Iterable<string>): ReadonlyArray<string> =>
        PluginLoader.idsOf(names).filter(id => !PluginPackages.isStock(id))

    // the .odplug of every installed plugin with these ids, a missing one fails with its id
    export const archivesOf = (ids: ReadonlyArray<string>): Promise<ReadonlyArray<ArrayBuffer>> =>
        Promise.all(ids.map(id => PluginStorage.readLoaded(id).catch((reason: unknown) =>
            Promise.reject(new Error(`The plugin ${id} is used but its file is not on this device (${Errors.toString(reason)})`)))))

    // the plugin versions the box names say, installed or not
    export const versionsUsedBy = (names: Iterable<string>): ReadonlyArray<PluginStorage.Version> =>
        Array.from(new Map(Array.from(names).flatMap((boxName): ReadonlyArray<[string, PluginStorage.Version]> => {
            const name = PluginBindings.versioned(boxName)
            const id = PluginBoxNames.pluginIdOf(name)
            if (id === "" || PluginPackages.isStock(id)) {return []}
            return PluginBoxNames.buildOf(name).mapOr(build => [[`${id}:${build}`, {id, build}]], [])
        })).values())

    export const carry = (versions: ReadonlyArray<PluginStorage.Version>): Promise<ReadonlyArray<Carried>> =>
        Promise.all(versions.map(async version => {
            const archive = await Promises.tryCatch(PluginStorage.readVersion(version))
            if (archive.status === "resolved") {return {version, archive: Option.wrap(archive.value)}}
            console.warn(`The .odplug of ${version.id} ${version.build} is not on this device`, archive.error)
            return {version, archive: Option.None}
        }))

    const arrivalsOf = (archives: ReadonlyArray<ArrayBuffer>): Promise<ReadonlyArray<Arrival>> =>
        Promise.all(archives.map(async archive =>
            ({archive, manifest: await PluginPackages.manifestOf(archive), build: await PluginPackages.buildOf(archive)})))

    const isRunning = ({manifest: {id}, build}: Arrival): boolean => PluginPackages.byId(`${id}:${build}`).nonEmpty()

    // whether the app installed the plugin itself (PluginPackages.install), the storage knows nothing of it
    const isOfHost = async (id: string): Promise<boolean> => {
        const build = PluginPackages.byId(id).unwrapOrUndefined()?.manifest.build
        return isDefined(build) && !await PluginStorage.isInstalled(id) && !await PluginStorage.holds({id, build})
    }

    // the arriving versions this device does not have yet
    export const missing = async (archives: ReadonlyArray<ArrayBuffer>): Promise<ReadonlyArray<Arrival>> => {
        const arrivals = await arrivalsOf(archives)
        const present = await Promise.all(arrivals.map(async arrival => {
            const {manifest: {id}, build} = arrival
            return PluginPackages.isStock(id) || await PluginStorage.isIntact({id, build})
                || ((isRunning(arrival) || !PluginResolver.wantsExactVersions()) && await isOfHost(id))
        }))
        return arrivals.filter((_, index) => !present[index])
    }

    // the versions this device kept in an earlier session run again, nobody is asked twice
    const restoreKept = async (archives: ReadonlyArray<ArrayBuffer>): Promise<void> => {
        for (const arrival of await arrivalsOf(archives)) {
            const {archive, manifest: {id}, build} = arrival
            if (PluginPackages.isStock(id) || isRunning(arrival) || !await PluginStorage.isIntact({id, build})) {continue}
            const asNewest = PluginPackages.byId(id).isEmpty() && await PluginStorage.isNewestBuild(build)
            const installing = await Promises.tryCatch(PluginPackages.install(archive, false, asNewest))
            if (installing.status === "rejected") {
                RuntimeNotifier.notify({message: `The plugin ${id}: ${Errors.toString(installing.error)}`, icon: "Warning"})
            }
        }
    }

    // the builds the names without one stand for in a project that travelled with these plugins
    export const bindingsOf = async (archives: ReadonlyArray<ArrayBuffer>): Promise<PluginBindings.Bindings> => {
        const arrivals = await arrivalsOf(archives)
        return new Map([...PluginBindings.all(), ...arrivals.map(({manifest: {id}, build}): [string, UUID.String] => [id, build])])
    }

    const labelOf = ({name, version}: PluginManifest): string => isDefined(version) ? `${name} ${version}` : name

    // asks once before the missing plugins install, Cancel rejects with an abort and installs nothing
    export const install = async (archives: ReadonlyArray<ArrayBuffer>, ask: boolean): Promise<void> => {
        const arrivals = await missing(archives)
        if (arrivals.length === 0) {return restoreKept(archives)}
        if (ask) {
            const approved = await RuntimeNotifier.approve({
                headline: "Install Plugins",
                message: `This project uses ${arrivals.map(({manifest}) => labelOf(manifest)).join(", ")}, not installed yet. `
                    + "A plugin adds its own devices to openDAW. Its code runs sandboxed, with no access to the internet or "
                    + "your other projects. Only install plugins from people you trust.",
                approveText: "Install", cancelText: "Cancel"
            })
            if (!approved) {throw Errors.AbortError}
        }
        await restoreKept(archives)
        for (const {archive, manifest, build} of arrivals) {
            const {id} = manifest
            // the newest one becomes the version of new devices when none is installed
            const isOlder = arrivals.some(other => other.manifest.id === id && PluginUpdates.isAhead(other.manifest, manifest))
            const isKnown = isOlder || await PluginStorage.isInstalled(id) || await isOfHost(id)
            const installing = await Promises.tryCatch<unknown>(isKnown ? PluginStorage.installBeside(archive) : PluginStorage.install(archive))
            if (installing.status === "resolved") {continue}
            // it runs in this session but could not be kept, the project opens
            if (PluginPackages.byId(`${id}:${build}`).isEmpty()) {throw installing.error}
            RuntimeNotifier.notify({message: Errors.toString(installing.error), icon: "Warning"})
        }
    }

    // the address of a version's .odplug between peers in a live room is its build, an older openDAW asks by the plugin's id
    export const assetIdOf = (key: string): Promise<UUID.Bytes> => {
        const build = key.substring(key.indexOf(":") + 1)
        return UUID.validateString(build) ? Promise.resolve(UUID.parse(build)) : UUID.sha256(new TextEncoder().encode(key).buffer)
    }

    // the kept version a peer asks for by its asset id
    export const versionOfAsset = async (uuid: UUID.Bytes): Promise<Option<PluginStorage.Version>> => {
        const version = await PluginStorage.versionOfBuild(UUID.toString(uuid))
        if (version.nonEmpty()) {return version}
        for (const id of (await PluginStorage.storedAt()).keys()) {
            if (UUID.equals(await assetIdOf(id), uuid)) {return Option.wrap({id, build: await PluginStorage.contentIdOf(id)})}
        }
        return Option.None
    }

    // the plugin a peer asks for by its asset id, when PluginStorage.readLoaded has what it asks for
    export const idOfAsset = async (uuid: UUID.Bytes): Promise<Option<string>> => {
        for (const id of await PluginStorage.readableIds()) {
            if (UUID.equals(await assetIdOf(id), uuid)) {return Option.wrap(id)}
            const build = await Promises.tryCatch(PluginStorage.readLoaded(id).then(PluginPackages.buildOf))
            if (build.status === "resolved" && UUID.equals(UUID.parse(build.value), uuid)) {return Option.wrap(id)}
        }
        return Option.None
    }

    export type Fetch = Func<string, Promise<ArrayBuffer>>

    const sources: { room: Optional<Fetch>, community: Optional<Fetch> } = {room: undefined, community: undefined}

    // set while a live room is open: a peer in it serves the plugins this user does not hold, asked by id
    export const installRemote = (fetcher: Optional<Fetch>): void =>
        installRemoteVersions(isDefined(fetcher) ? key => fetcher(key.split(":")[0]) : undefined)

    // the same, asked for one version by its key (PluginManifests.keyOf), by id for a room that names no version
    export const installRemoteVersions = (fetcher: Optional<Fetch>): void => {sources.room = fetcher}

    // serves the shared versions by their build
    export const installCommunity = (fetcher: Optional<Fetch>): void => {sources.community = fetcher}

    const isVersion = async (archive: ArrayBuffer, {id, build}: PluginStorage.Version): Promise<boolean> => {
        if (await PluginPackages.buildOf(archive) !== build) {return false}
        const manifest = await Promises.tryCatch(PluginPackages.manifestOf(archive))
        return manifest.status === "resolved" && manifest.value.id === id
    }

    // a project opens although a version of it does not install (a placeholder) or cannot be kept (it runs in this session)
    const installFor = async ({id, build}: PluginStorage.Version, archive: ArrayBuffer): ReturnType<PluginResolver.Load> => {
        const installing = await Promises.tryCatch(PluginStorage.installBuild(archive))
        if (installing.status === "resolved") {return schemasOf(installing.value.manifest)}
        RuntimeNotifier.notify({message: `The plugin ${id}: ${Errors.toString(installing.error)}`, icon: "Warning"})
        return PluginPackages.byId(`${id}:${build}`).flatMap(({manifest}) => schemasOf(manifest))
    }

    const schemasOf = ({schema, boxes}: PluginManifest) => Option.wrap([schema, ...(boxes ?? [])].filter(isDefined))

    // the version itself or nothing, a file that is another one is refused
    const fetchVersion = async (version: PluginStorage.Version): Promise<Option<ArrayBuffer>> => {
        const {id, build} = version
        // a plugin that is not installed at all is the user's decision
        const community = PluginPackages.byId(id).nonEmpty() ? sources.community : undefined
        const attempts = [
            ...(isDefined(community) ? [() => community(build)] : []),
            ...Option.wrap(sources.room).mapOr(room => [() => room(`${id}:${build}`)], [])
        ]
        for (const attempt of attempts) {
            const fetched = await Promises.tryCatch(attempt())
            if (fetched.status === "resolved" && await isVersion(fetched.value, version)) {return Option.wrap(fetched.value)}
        }
        return Option.None
    }

    // the resolver's loader: the version a project names, from this device, the Community or a peer, none answers a placeholder
    export const load: PluginResolver.Load = async ({pluginId, boxType}) => {
        if (pluginId === "" || PluginPackages.isStock(pluginId)) {return Option.None}
        const optBuild = PluginBoxNames.buildOf(PluginBindings.versioned(boxType))
        if (optBuild.isEmpty()) {return loadUnversioned(pluginId)}
        const version: PluginStorage.Version = {id: pluginId, build: optBuild.unwrap("build")}
        const installed = PluginPackages.byId(`${version.id}:${version.build}`)
        if (installed.nonEmpty()) {return schemasOf(installed.unwrap("installed").manifest)}
        const kept = await PluginStorage.holds(version)
            ? await Promises.tryCatch(PluginStorage.readVersion(version)).then(read =>
                read.status === "resolved" ? Option.wrap(read.value) : Option.None) : Option.None
        const held = kept.nonEmpty() && await isVersion(kept.unwrap("kept"), version) ? kept : await fetchVersion(version)
        if (held.isEmpty()) {
            if (isDefined(sources.room)) {
                RuntimeNotifier.notify({message: `Nobody in this room holds this version of the plugin ${pluginId}.`, icon: "Warning"})
            }
            return Option.None
        }
        return installFor(version, held.unwrap("held"))
    }

    // a name without a build, bound to none: a room of an older openDAW
    const loadUnversioned = async (pluginId: string): ReturnType<PluginResolver.Load> => {
        const installed = PluginPackages.byId(pluginId)
        if (installed.nonEmpty()) {return schemasOf(installed.unwrap("installed").manifest)}
        const room = sources.room
        if (!isDefined(room)) {return Option.None}
        const fetched = await Promises.tryCatch(room(pluginId))
        if (fetched.status === "rejected") {
            RuntimeNotifier.notify({message: `Nobody in this room holds the plugin ${pluginId}.`, icon: "Warning"})
            return Option.None
        }
        const {id} = await PluginPackages.manifestOf(fetched.value)
        if (id !== pluginId) {return Errors.warn(`A peer sent the plugin ${id} for ${pluginId}`)}
        return installFor({id, build: await PluginPackages.buildOf(fetched.value)}, fetched.value)
    }
}

// an app without a loader of its own reads the versions it kept, one that cannot be read leaves the installed one
PluginResolver.installDefault(ref => PluginTravel.load(ref).catch((reason: unknown) => {
    console.warn(`The plugin ${ref.pluginId} could not be read`, reason)
    return Option.None
}))
