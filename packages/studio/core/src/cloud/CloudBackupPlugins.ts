import {Errors, Func, isDefined, panic, Procedure, Progress, Provider, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {network, Promises} from "@opendaw/lib-runtime"
import {CloudHandler} from "./CloudHandler"
import {PluginUses} from "../plugins/PluginUses"
import {TimedCatalog} from "./TimedCatalog"
import {PluginStorage} from "../plugins/PluginStorage"

type Shelf = {
    readonly path: string
    readonly storedAt: Provider<Promise<Map<string, number>>>
    readonly tombstones: Provider<Promise<TimedCatalog.Tombstones>>
    readonly writeTombstones: Func<TimedCatalog.Tombstones, Promise<void>>
    readonly discard: Func<string, Promise<void>>
    // of the ones another device deleted, which this one still uses, and their new storage time
    readonly keep: Func<ReadonlyArray<string>, Promise<ReadonlyMap<string, number>>>
    readonly read: Func<string, Promise<ArrayBuffer>>
    // kept in another place already, nothing to download
    readonly holds: Func<string, Promise<boolean>>
    readonly receive: (id: string, archive: ArrayBuffer, storedAt: number) => Promise<unknown>
}

// every installed .odplug, used by a project or not, and the older versions projects use
// a later storage time is a newer install of the same id
export class CloudBackupPlugins {
    static readonly RemotePath = "plugins"
    static readonly RemoteCatalogPath = `${this.RemotePath}/index.json`
    static readonly RemoteTombstonesPath = `${this.RemotePath}/tombstones.json`

    static readonly RemoteBindingsPath = `${this.RemotePath}/unversioned.json`

    static readonly #Newest: Shelf = {
        path: this.RemotePath,
        storedAt: PluginStorage.storedAt,
        tombstones: PluginStorage.tombstones,
        writeTombstones: PluginStorage.writeTombstones,
        discard: async id => {
            const build = await Promises.tryCatch(PluginStorage.contentIdOf(id))
            const isUsed = build.status === "resolved" && (await PluginUses.among([build.value])).length > 0
            await (isUsed ? PluginStorage.discardForNewDevices(id) : PluginStorage.discard(id))
        },
        keep: () => Promise.resolve(new Map()),
        read: PluginStorage.read,
        holds: () => Promise.resolve(false),
        receive: (_id, archive, storedAt) => PluginStorage.install(archive, storedAt)
    }

    static readonly #Builds: Shelf = {
        path: `${this.RemotePath}/builds`,
        storedAt: PluginStorage.buildsStoredAt,
        tombstones: PluginStorage.buildTombstones,
        writeTombstones: PluginStorage.writeBuildTombstones,
        discard: build => PluginStorage.discardBuild(UUID.asString(build)),
        keep: async builds => {
            const kept = new Map<string, number>()
            for (const build of await PluginUses.among(builds)) {kept.set(build, await PluginStorage.keepBuild(UUID.asString(build)))}
            return kept
        },
        read: build => PluginStorage.readBuild(UUID.asString(build)),
        holds: build => PluginStorage.isNewestBuild(UUID.asString(build)),
        receive: (build, archive, storedAt) => PluginStorage.receiveBuild(UUID.asString(build), archive, storedAt)
    }

    static pathFor(id: string): string {return `${this.RemotePath}/${id}${PluginStorage.Extension}`}

    static async start(cloudHandler: CloudHandler, progress: Progress.Handler, log: Procedure<string>) {
        const [builds, newest] = Progress.split(progress, 2)
        // before any plugin installs: names without a build stand for the same version on every device
        await CloudBackupPlugins.#syncBindings(cloudHandler)
        await CloudBackupPlugins.#sync(CloudBackupPlugins.#Builds, cloudHandler, builds, log)
        await CloudBackupPlugins.#sync(CloudBackupPlugins.#Newest, cloudHandler, newest, log)
    }

    static async #syncBindings(cloudHandler: CloudHandler) {
        const remote = await CloudBackupPlugins.#downloadText(cloudHandler, this.RemoteBindingsPath)
        const merged = new TextDecoder().decode(TimedCatalog.encodeJson(await PluginStorage.adoptBindings(remote)))
        if (merged !== remote && merged !== "{}") {
            await cloudHandler.upload(this.RemoteBindingsPath, new TextEncoder().encode(merged).buffer)
        }
    }

    static async #sync(shelf: Shelf, cloudHandler: CloudHandler, progress: Progress.Handler, log: Procedure<string>) {
        log("Collecting plugins...")
        const local = await shelf.storedAt()
        const [catalog, remoteTombstones, localTombstones] = await Promise.all([
            CloudBackupPlugins.#downloadText(cloudHandler, `${shelf.path}/index.json`).then(TimedCatalog.parseCatalog),
            CloudBackupPlugins.#downloadText(cloudHandler, `${shelf.path}/tombstones.json`).then(TimedCatalog.parse),
            shelf.tombstones()
        ])
        const tombstones = TimedCatalog.merge(localTombstones, remoteTombstones)
        if (!TimedCatalog.same(tombstones, localTombstones)) {await shelf.writeTombstones(tombstones)}
        if (!TimedCatalog.same(tombstones, remoteTombstones)) {
            log("Syncing plugin removals...")
            await cloudHandler.upload(`${shelf.path}/tombstones.json`, TimedCatalog.encodeJson(tombstones))
        }
        return new CloudBackupPlugins(shelf, cloudHandler, local, catalog, tombstones, log).#start(progress)
    }

    static #downloadText(cloudHandler: CloudHandler, path: string): Promise<string> {
        return cloudHandler.download(path)
            .then(bytes => new TextDecoder().decode(bytes))
            .catch(reason => reason instanceof Errors.FileNotFound ? "" : panic(reason))
    }

    readonly #shelf: Shelf
    readonly #cloudHandler: CloudHandler
    readonly #local: Map<string, number>
    readonly #catalog: Map<string, number>
    readonly #tombstones: TimedCatalog.Tombstones
    readonly #log: Procedure<string>

    private constructor(shelf: Shelf,
                        cloudHandler: CloudHandler,
                        local: Map<string, number>,
                        catalog: Map<string, number>,
                        tombstones: TimedCatalog.Tombstones,
                        log: Procedure<string>) {
        this.#shelf = shelf
        this.#cloudHandler = cloudHandler
        this.#local = local
        this.#catalog = catalog
        this.#tombstones = tombstones
        this.#log = log
    }

    #pathFor(id: string): string {return `${this.#shelf.path}/${id}${PluginStorage.Extension}`}

    #isRemoved(id: string, storedAt: number): boolean {
        const removedAt = this.#tombstones[id]
        return isDefined(removedAt) && removedAt >= storedAt
    }

    async #start(progress: Progress.Handler) {
        const [uploadProgress, downloadProgress] = Progress.split(progress, 2)
        const catalogBefore = JSON.stringify(Object.fromEntries(this.#catalog))
        await this.#purge()
        await this.#upload(uploadProgress)
        await this.#download(downloadProgress)
        if (JSON.stringify(Object.fromEntries(this.#catalog)) !== catalogBefore) {
            await this.#cloudHandler.upload(`${this.#shelf.path}/index.json`, TimedCatalog.encodeJson(Object.fromEntries(this.#catalog)))
        }
    }

    async #purge() {
        const removed = Array.from(this.#local).filter(([id, storedAt]) => this.#isRemoved(id, storedAt)).map(([id]) => id)
        const kept = removed.length === 0 ? new Map<string, number>() : await this.#shelf.keep(removed)
        kept.forEach((storedAt, id) => this.#local.set(id, storedAt))
        for (const id of removed) {
            if (kept.has(id)) {continue}
            this.#log(`Removing plugin ${id}`)
            await this.#shelf.discard(id)
            this.#local.delete(id)
        }
        for (const [id, storedAt] of Array.from(this.#catalog)) {
            if (!this.#isRemoved(id, storedAt)) {continue}
            await Promises.tryCatch(this.#cloudHandler.delete(this.#pathFor(id)))
            this.#catalog.delete(id)
        }
    }

    async #upload(progress: Progress.Handler) {
        const newer = Array.from(this.#local).filter(([id, storedAt]) => (this.#catalog.get(id) ?? -1) < storedAt)
        if (newer.length === 0) {
            progress(1.0)
            return
        }
        await Promises.sequentialAll(newer.map(([id, storedAt], index, {length}) => async () => {
            progress((index + 1) / length)
            this.#log(`Uploading plugin ${id}`)
            const archive = await this.#shelf.read(id)
            await Promises.approvedRetry(() => this.#cloudHandler.upload(this.#pathFor(id), archive), error => ({
                headline: "Upload failed",
                message: `Failed to upload the plugin ${id}. '${error}'`,
                approveText: "Retry",
                cancelText: "Cancel"
            }))
            this.#catalog.set(id, storedAt)
        }))
        progress(1.0)
    }

    async #download(progress: Progress.Handler) {
        const newer = Array.from(this.#catalog).filter(([id, storedAt]) => (this.#local.get(id) ?? -1) < storedAt)
        if (newer.length === 0) {
            progress(1.0)
            return
        }
        await Promises.sequentialAll(newer.map(([id, storedAt], index, {length}) => async () => {
            progress((index + 1) / length)
            if (await this.#shelf.holds(id)) {return}
            this.#log(`Downloading plugin ${id}`)
            const archive = await Promises.guardedRetry(() => this.#cloudHandler.download(this.#pathFor(id)), network.defaultRetry)
            const installed = await Promises.tryCatch(this.#shelf.receive(id, archive, storedAt))
            if (installed.status === "rejected") {
                RuntimeNotifier.notify({message: `The plugin ${id} from the backup could not be installed: ${Errors.toString(installed.error)}`, icon: "Warning"})
            }
        }))
        progress(1.0)
    }
}
