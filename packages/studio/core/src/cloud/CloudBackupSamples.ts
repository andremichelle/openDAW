import {Arrays, Errors, panic, Procedure, Progress, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {network, Promises} from "@opendaw/lib-runtime"
import {SamplePeaks} from "@opendaw/lib-fusion"
import {Sample} from "@opendaw/studio-adapters"
import {SampleStorage} from "../samples"
import {FactoryCatalog} from "../FactoryCatalog"
import {CloudHandler} from "./CloudHandler"
import {CloudBackupStructure} from "./CloudBackupStructure"
import {CloudBackupTombstones} from "./CloudBackupTombstones"
import {Workers} from "../Workers"
import {WavFile} from "@opendaw/lib-dsp"

type SampleDomains = Record<"stock" | "local" | "cloud", ReadonlyArray<Sample>>

export class CloudBackupSamples {
    static readonly RemotePath = "samples"
    static readonly RemoteCatalogPath = `${this.RemotePath}/index.json`
    static readonly areSamplesEqual = ({uuid: a}: Sample, {uuid: b}: Sample) => a === b

    static pathFor(uuid: UUID.String): string {return `${this.RemotePath}/${uuid}.wav`}

    static async start(cloudHandler: CloudHandler,
                       progress: Progress.Handler,
                       log: Procedure<string>) {
        log("Collecting all sample domains...")
        const [stock, local, cloud] = await Promise.all([
            FactoryCatalog.get().samples(),
            SampleStorage.get().list(),
            cloudHandler.download(CloudBackupSamples.RemoteCatalogPath)
                .then(json => JSON.parse(new TextDecoder().decode(json)))
                .catch(reason => reason instanceof Errors.FileNotFound ? Arrays.empty() : panic(reason))
        ])
        const trashed = CloudBackupStructure.trashedUuids(await SampleStorage.get().structure.load())
        return new CloudBackupSamples(cloudHandler, {stock, local, cloud}, trashed, log).#start(progress)
    }

    readonly #cloudHandler: CloudHandler
    readonly #sampleDomains: SampleDomains
    readonly #trashed: ReadonlySet<UUID.String>
    readonly #log: Procedure<string>

    private constructor(cloudHandler: CloudHandler,
                        sampleDomains: SampleDomains,
                        trashed: ReadonlySet<UUID.String>,
                        log: Procedure<string>) {
        this.#cloudHandler = cloudHandler
        this.#sampleDomains = sampleDomains
        this.#trashed = trashed
        this.#log = log
    }

    async #start(progress: Progress.Handler) {
        const storage = SampleStorage.get()
        const tombstones = await CloudBackupTombstones.sync(this.#cloudHandler, CloudBackupSamples.RemotePath,
            await storage.loadTrashedIds(), this.#log)
        await storage.saveTrashedIds(tombstones)
        const [uploadProgress, trashProgress, downloadProgress] = Progress.splitWithWeights(progress, [0.45, 0.10, 0.45])
        await this.#upload(uploadProgress)
        await this.#trash(tombstones, trashProgress)
        await this.#download(tombstones, downloadProgress)
        // Deleted for good elsewhere, still sitting here: it goes to this device's trash, not to the bin.
        await CloudBackupStructure.trashLocally(storage.structure, this.#sampleDomains.local
            .map(({uuid}) => uuid)
            .filter(uuid => tombstones.includes(uuid) && !this.#trashed.has(uuid)))
        await CloudBackupStructure.sync(this.#cloudHandler, storage.structure, CloudBackupSamples.RemotePath, this.#log)
    }

    async #upload(progress: Progress.Handler) {
        const {stock, local, cloud} = this.#sampleDomains
        const maybeUnsyncedSamples = Arrays.subtract(local, stock, CloudBackupSamples.areSamplesEqual)
        const unsyncedSamples = Arrays.subtract(maybeUnsyncedSamples, cloud, CloudBackupSamples.areSamplesEqual)
            .filter(({uuid}) => !this.#trashed.has(uuid))
        if (unsyncedSamples.length === 0) {
            this.#log("No unsynced samples found.")
            progress(1.0)
            return
        }
        const uploadedSamples = await Promises.sequentialAll(unsyncedSamples.map((sample, index, {length}) =>
            async () => {
                progress((index + 1) / length)
                this.#log(`Uploading sample '${sample.name}'`)
                // the stored file as it is (16 bit stays 16 bit): the same bytes a published bundle holds, so a
                // server that keeps each file once keeps it once; the download decodes either
                const arrayBuffer = await SampleStorage.get().readAudio(UUID.parse(sample.uuid))
                    .then(bytes => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
                const path = CloudBackupSamples.pathFor(sample.uuid)
                await Promises.approvedRetry(() => this.#cloudHandler.upload(path, arrayBuffer), error => ({
                    headline: "Upload failed",
                    message: `Failed to upload sample '${sample.name}'. '${error}'`,
                    approveText: "Retry",
                    cancelText: "Cancel"
                }))
                return sample
            }))
        const catalog: Array<Sample> = Arrays.merge(cloud, uploadedSamples, CloudBackupSamples.areSamplesEqual)
        await this.#uploadCatalog(catalog)
        progress(1.0)
    }

    async #trash(trashed: ReadonlyArray<UUID.String>, progress: Progress.Handler) {
        const {cloud} = this.#sampleDomains
        const obsolete = Arrays.intersect(cloud, trashed, (sample, uuid) => sample.uuid === uuid)
        if (obsolete.length === 0) {
            progress(1.0)
            return
        }
        const approved = await RuntimeNotifier.approve({
            headline: "Delete Samples?",
            message: `Found ${obsolete.length} locally deleted samples. Delete from cloud as well?`,
            approveText: "Yes",
            cancelText: "No"
        })
        if (!approved) {
            progress(1.0)
            return
        }
        const result: ReadonlyArray<Sample> = await Promises.sequentialAll(
            obsolete.map((sample, index, {length}) => async () => {
                progress((index + 1) / length)
                this.#log(`Deleting '${sample.name}'`)
                await this.#cloudHandler.delete(CloudBackupSamples.pathFor(sample.uuid))
                return sample
            }))
        const catalog = cloud.slice()
        result.forEach((sample) => Arrays.removeIf(catalog, ({uuid}) => sample.uuid === uuid))
        await this.#uploadCatalog(catalog)
        progress(1.0)
    }

    async #download(trashed: ReadonlyArray<UUID.String>, progress: Progress.Handler) {
        const {cloud, local} = this.#sampleDomains
        const missingLocally = Arrays.subtract(cloud, local, CloudBackupSamples.areSamplesEqual)
        const download = Arrays.subtract(missingLocally, trashed, (sample, uuid) => sample.uuid === uuid)
        if (download.length === 0) {
            this.#log("No samples to download.")
            progress(1.0)
            return
        }
        await Promises.sequentialAll(download.map((sample, index, {length}) =>
            async () => {
                progress((index + 1) / length)
                this.#log(`Downloading sample '${sample.name}'`)
                const path = CloudBackupSamples.pathFor(sample.uuid)
                const buffer = await Promises.guardedRetry(() => this.#cloudHandler.download(path), network.defaultRetry)
                const audioData = WavFile.decodeFloats(buffer)
                const shifts = SamplePeaks.findBestFit(audioData.numberOfFrames)
                const peaks = await Workers.Peak.generateAsync(
                    Progress.Empty,
                    shifts,
                    audioData.frames,
                    audioData.numberOfFrames,
                    audioData.numberOfChannels) as ArrayBuffer
                await SampleStorage.get().save({
                    uuid: UUID.parse(sample.uuid),
                    audio: audioData,
                    peaks: peaks,
                    meta: sample
                })
                return sample
            }))
        this.#log("Download samples complete.")
        progress(1.0)
    }

    async #uploadCatalog(catalog: ReadonlyArray<Sample>) {
        this.#log("Uploading sample catalog...")
        const jsonString = JSON.stringify(catalog, null, 2)
        const buffer = new TextEncoder().encode(jsonString).buffer
        return this.#cloudHandler.upload(CloudBackupSamples.RemoteCatalogPath, buffer)
    }
}