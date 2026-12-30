import {Errors, Func, isDefined, panic, Procedure, Progress, Provider, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {network, Promises} from "@opendaw/lib-runtime"
import {CloudHandler} from "./CloudHandler"
import {TimedCatalog} from "./TimedCatalog"
import {PluginStorage} from "../plugins/PluginStorage"

type Shelf = {
    readonly path: string
    readonly storedAt: Provider<Promise<Map<string, number>>>
    readonly tombstones: Provider<Promise<TimedCatalog.Tombstones>>
    readonly writeTombstones: Func<TimedCatalog.Tombstones, Promise<void>>
    readonly discard: Func<string, Promise<void>>
    readonly read: Func<string, Promise<ArrayBuffer>>
    readonly receive: (id: string, archive: ArrayBuffer, storedAt: number) => Promise<unknown>
}

// every installed .odplug, used by a project or not, and the older versions projects use
// a later storage time is a newer install of the same id
export class CloudBackupPlugins {
    static readonly RemotePath = "plugins"
    static readonly RemoteCatalogPath = `${this.RemotePath}/index.json`
    static readonly RemoteTombstonesPath = `${this.RemotePath}/tombstones.json`

    static readonly #Newest: Shelf = {
        path: this.RemotePath,
        storedAt: PluginStorage.storedAt,
        tombstones: PluginStorage.tombstones,
        writeTombstones: PluginStorage.writeTombstones,
        discard: PluginStorage.discard,
        read: PluginStorage.read,
        receive: (_id, archive, storedAt) => PluginStorage.install(archive, storedAt)
    }

    static readonly #Builds: Shelf = {
        path: `${this.RemotePath}/builds`,
        storedAt: PluginStorage.buildsStoredAt,
        tombstones: PluginStorage.buildTombstones,
        writeTombstones: PluginStorage.writeBuildTombstones,
        discard: build => PluginStorage.discardBuild(UUID.asString(build)),
        read: build => PluginStorage.readBuild(UUID.asString(build)),
        receive: (build, archive, storedAt) => PluginStorage.receiveBuild(UUID.asString(build), archive, storedAt)
    }

    static pathFor(id: string): string {return `${this.RemotePath}/${id}${PluginStorage.Extension}`}

    static async start(cloudHandler: CloudHandler, progress: Progress.Handler, log: Procedure<string>) {
        const [newest, builds] = Progress.split(progress, 2)
        await CloudBackupPlugins.#sync(CloudBackupPlugins.#Newest, cloudHandler, newest, log)
        await CloudBackupPlugins.#sync(CloudBackupPlugins.#Builds, cloudHandler, builds, log)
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
        for (const [id, storedAt] of Array.from(this.#local)) {
            if (!this.#isRemoved(id, storedAt)) {continue}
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
