import {Errors, isDefined, panic, Procedure, Progress, RuntimeNotifier} from "@opendaw/lib-std"
import {network, Promises} from "@opendaw/lib-runtime"
import {CloudHandler} from "./CloudHandler"
import {TimedCatalog} from "./TimedCatalog"
import {PluginStorage} from "../plugins/PluginStorage"
import {PluginPackages} from "../plugins/PluginPackages"

// every installed .odplug, used by a project or not; a later storage time is a newer install of the same id
export class CloudBackupPlugins {
    static readonly RemotePath = "plugins"
    static readonly RemoteCatalogPath = `${this.RemotePath}/index.json`
    static readonly RemoteTombstonesPath = `${this.RemotePath}/tombstones.json`

    static pathFor(id: string): string {return `${this.RemotePath}/${id}${PluginStorage.Extension}`}

    static async start(cloudHandler: CloudHandler, progress: Progress.Handler, log: Procedure<string>) {
        log("Collecting plugins...")
        const local = await PluginStorage.storedAt()
        const [catalog, remoteTombstones, localTombstones] = await Promise.all([
            CloudBackupPlugins.#downloadText(cloudHandler, CloudBackupPlugins.RemoteCatalogPath).then(TimedCatalog.parseCatalog),
            CloudBackupPlugins.#downloadText(cloudHandler, CloudBackupPlugins.RemoteTombstonesPath).then(TimedCatalog.parse),
            PluginStorage.tombstones()
        ])
        const tombstones = TimedCatalog.merge(localTombstones, remoteTombstones)
        if (!TimedCatalog.same(tombstones, localTombstones)) {await PluginStorage.writeTombstones(tombstones)}
        if (!TimedCatalog.same(tombstones, remoteTombstones)) {
            log("Syncing plugin removals...")
            await cloudHandler.upload(CloudBackupPlugins.RemoteTombstonesPath, TimedCatalog.encodeJson(tombstones))
        }
        return new CloudBackupPlugins(cloudHandler, local, catalog, tombstones, log).#start(progress)
    }

    static #downloadText(cloudHandler: CloudHandler, path: string): Promise<string> {
        return cloudHandler.download(path)
            .then(bytes => new TextDecoder().decode(bytes))
            .catch(reason => reason instanceof Errors.FileNotFound ? "" : panic(reason))
    }

    readonly #cloudHandler: CloudHandler
    readonly #local: Map<string, number>
    readonly #catalog: Map<string, number>
    readonly #tombstones: TimedCatalog.Tombstones
    readonly #log: Procedure<string>

    private constructor(cloudHandler: CloudHandler,
                        local: Map<string, number>,
                        catalog: Map<string, number>,
                        tombstones: TimedCatalog.Tombstones,
                        log: Procedure<string>) {
        this.#cloudHandler = cloudHandler
        this.#local = local
        this.#catalog = catalog
        this.#tombstones = tombstones
        this.#log = log
    }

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
            await this.#cloudHandler.upload(CloudBackupPlugins.RemoteCatalogPath, TimedCatalog.encodeJson(Object.fromEntries(this.#catalog)))
        }
    }

    async #purge() {
        for (const [id, storedAt] of Array.from(this.#local)) {
            if (!this.#isRemoved(id, storedAt)) {continue}
            this.#log(`Removing plugin ${id}`)
            await PluginStorage.discard(id)
            this.#local.delete(id)
        }
        for (const [id, storedAt] of Array.from(this.#catalog)) {
            if (!this.#isRemoved(id, storedAt)) {continue}
            await Promises.tryCatch(this.#cloudHandler.delete(CloudBackupPlugins.pathFor(id)))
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
            const archive = await PluginStorage.read(id)
            await Promises.approvedRetry(() => this.#cloudHandler.upload(CloudBackupPlugins.pathFor(id), archive), error => ({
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
            const archive = await Promises.guardedRetry(() => this.#cloudHandler.download(CloudBackupPlugins.pathFor(id)), network.defaultRetry)
            if (PluginPackages.byId(id).nonEmpty()) {
                await PluginStorage.keep(id, archive, storedAt)
                return
            }
            const installed = await Promises.tryCatch(PluginStorage.install(archive, storedAt))
            if (installed.status === "rejected") {
                RuntimeNotifier.notify({message: `The plugin ${id} from the backup could not be installed: ${Errors.toString(installed.error)}`, icon: "Warning"})
            }
        }))
        progress(1.0)
    }
}
