import {Errors, Func, isDefined, Option, Optional, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {PluginManifest, PluginResolver} from "@opendaw/studio-adapters"
import {PluginLoader} from "./PluginLoader"
import {PluginPackages} from "./PluginPackages"
import {PluginStorage} from "./PluginStorage"
import {Promises} from "@opendaw/lib-runtime"

// plugins installed from an .odplug go wherever a project goes, stock plugins ship with openDAW
export namespace PluginTravel {
    export type Arrival = { readonly archive: ArrayBuffer, readonly manifest: PluginManifest }

    // the ids of the installed plugins the box names belong to
    export const usedBy = (names: Iterable<string>): ReadonlyArray<string> =>
        PluginLoader.idsOf(names).filter(id => !PluginPackages.isStock(id))

    // the kept .odplug of every installed plugin with these ids, a missing one fails with its id
    export const archivesOf = (ids: ReadonlyArray<string>): Promise<ReadonlyArray<ArrayBuffer>> =>
        Promise.all(ids.map(id => PluginStorage.read(id).catch((reason: unknown) =>
            Promise.reject(new Error(`The plugin ${id} is used but its file is not on this device (${Errors.toString(reason)})`)))))

    // the arriving plugins that are not installed here yet
    export const missing = async (archives: ReadonlyArray<ArrayBuffer>): Promise<ReadonlyArray<Arrival>> => {
        const arrivals = await Promise.all(archives.map(async archive => ({archive, manifest: await PluginPackages.manifestOf(archive)})))
        return arrivals.filter(({manifest: {id}}) => PluginPackages.byId(id).isEmpty())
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
        for (const {archive} of arrivals) {await PluginStorage.install(archive)}
    }

    // the address of a plugin's .odplug between peers in a live room
    export const assetIdOf = (id: string): Promise<UUID.Bytes> => UUID.sha256(new TextEncoder().encode(id).buffer)

    // the kept plugin a peer asks for by its asset id
    export const idOfAsset = async (uuid: UUID.Bytes): Promise<Option<string>> => {
        for (const id of (await PluginStorage.storedAt()).keys()) {
            if (UUID.equals(await assetIdOf(id), uuid)) {return Option.wrap(id)}
        }
        return Option.None
    }

    const remote: { fetch: Optional<Func<string, Promise<ArrayBuffer>>> } = {fetch: undefined}

    // set while a live room is open: a peer in it serves the plugins this user does not hold
    export const installRemote = (fetcher: Optional<Func<string, Promise<ArrayBuffer>>>): void => {remote.fetch = fetcher}

    // the resolver's loader: a plugin a live room uses installs from a peer without asking, none answers a placeholder
    export const load: PluginResolver.Load = async ({pluginId}) => {
        const fetch = remote.fetch
        if (pluginId === "" || PluginPackages.isStock(pluginId) || !isDefined(fetch)) {return Option.None}
        const installed = PluginPackages.byId(pluginId)
        if (installed.isEmpty()) {
            const fetched = await Promises.tryCatch(fetch(pluginId))
            if (fetched.status === "rejected") {
                RuntimeNotifier.notify({message: `Nobody in this room holds the plugin ${pluginId}.`, icon: "Warning"})
                return Option.None
            }
            const {id} = await PluginPackages.manifestOf(fetched.value)
            if (id !== pluginId) {return Errors.warn(`A peer sent the plugin ${id} for ${pluginId}`)}
            await PluginStorage.install(fetched.value)
        }
        const {manifest: {schema, boxes}} = PluginPackages.byId(pluginId).unwrap(pluginId)
        return Option.wrap([schema, ...(boxes ?? [])].filter(isDefined))
    }
}
