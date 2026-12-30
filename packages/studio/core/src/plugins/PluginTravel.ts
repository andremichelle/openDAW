import {Errors, Func, isDefined, Option, Optional, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {PluginBindings, PluginBoxNames, PluginManifest, PluginResolver} from "@opendaw/studio-adapters"
import {PluginLoader} from "./PluginLoader"
import {PluginPackages} from "./PluginPackages"
import {PluginStorage} from "./PluginStorage"
import {Promises} from "@opendaw/lib-runtime"

// plugins installed from an .odplug go wherever a project goes, stock plugins ship with openDAW
export namespace PluginTravel {
    export type Arrival = { readonly archive: ArrayBuffer, readonly manifest: PluginManifest, readonly build: UUID.String }

    // the versions of the installed plugins the box names belong to
    export const usedBy = (names: Iterable<string>): ReadonlyArray<PluginStorage.Version> =>
        PluginLoader.idsOf(names).flatMap(key => PluginPackages.byId(key).mapOr(({manifest: {id, build}}) =>
            isDefined(build) ? [{id, build}] : [], []))

    // the .odplug of every version, a missing one fails with its id
    export const archivesOf = (versions: ReadonlyArray<PluginStorage.Version>): Promise<ReadonlyArray<ArrayBuffer>> =>
        Promise.all(versions.map(version => PluginStorage.readVersion(version).catch((reason: unknown) =>
            Promise.reject(new Error(`The plugin ${version.id} is used but its file is not on this device (${reason instanceof Error ? reason.message : String(reason)})`)))))

    const arrivalsOf = (archives: ReadonlyArray<ArrayBuffer>): Promise<ReadonlyArray<Arrival>> =>
        Promise.all(archives.map(async archive =>
            ({archive, manifest: await PluginPackages.manifestOf(archive), build: await PluginPackages.buildOf(archive)})))

    const isInstalled = ({manifest: {id}, build}: Arrival): boolean => PluginPackages.byId(`${id}:${build}`).nonEmpty()

    // the arriving versions this device does not have yet
    export const missing = async (archives: ReadonlyArray<ArrayBuffer>): Promise<ReadonlyArray<Arrival>> => {
        const arrivals = await arrivalsOf(archives)
        const held = await Promise.all(arrivals.map(({manifest: {id}, build}) => PluginStorage.holds({id, build})))
        return arrivals.filter((arrival, index) => !held[index] && !isInstalled(arrival) && !PluginPackages.isStock(arrival.manifest.id))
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
        if (arrivals.length === 0) {return}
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
        for (const {archive} of arrivals) {await PluginStorage.installBuild(archive)}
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

    export type Fetch = Func<string, Promise<ArrayBuffer>>

    const sources: { room: Optional<Fetch>, community: Optional<Fetch> } = {room: undefined, community: undefined}

    // set while a live room is open: a peer in it serves the plugins this user does not hold, by key or by id
    export const installRemote = (fetcher: Optional<Fetch>): void => {sources.room = fetcher}

    // serves the shared versions by their build
    export const installCommunity = (fetcher: Optional<Fetch>): void => {sources.community = fetcher}

    const schemasOf = ({schema, boxes}: PluginManifest) => Option.wrap([schema, ...(boxes ?? [])].filter(isDefined))

    // the version itself or nothing, a file that is another one is refused
    const fetchVersion = async ({id, build}: PluginStorage.Version): Promise<Option<ArrayBuffer>> => {
        // a plugin that is not installed at all is the user's decision
        const community = PluginPackages.byId(id).nonEmpty() ? sources.community : undefined
        const attempts = [
            ...(isDefined(community) ? [() => community(build)] : []),
            ...Option.wrap(sources.room).mapOr(room => [() => room(`${id}:${build}`)], [])
        ]
        for (const attempt of attempts) {
            const fetched = await Promises.tryCatch(attempt())
            if (fetched.status === "resolved" && await PluginPackages.buildOf(fetched.value) === build) {return Option.wrap(fetched.value)}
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
        const held = await PluginStorage.holds(version)
            ? Option.wrap(await PluginStorage.readVersion(version)) : await fetchVersion(version)
        if (held.isEmpty()) {
            if (isDefined(sources.room)) {
                RuntimeNotifier.notify({message: `Nobody in this room holds this version of the plugin ${pluginId}.`, icon: "Warning"})
            }
            return Option.None
        }
        return schemasOf((await PluginStorage.installBuild(held.unwrap("held"))).manifest)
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
        return schemasOf((await PluginStorage.installBuild(fetched.value)).manifest)
    }
}
