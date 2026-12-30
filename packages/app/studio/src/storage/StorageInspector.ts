import {EmptyProcedure, int, Procedure, unitValue, UUID} from "@opendaw/lib-std"
import {Communicator, Messenger} from "@opendaw/lib-runtime"
import {StorageWalk} from "@opendaw/lib-fusion"
import {StorageInspectorProtocol} from "./StorageInspectorProtocol"
import {StorageScan} from "@opendaw/studio-core"
import {PluginBindings, PluginCatalogue} from "@opendaw/studio-adapters"
import {SampleFormats} from "./SampleFormats"

// the scan decodes projects with every box class, so it runs in its own worker that exists only while it runs
export namespace StorageInspector {
    const run = async <R>(job: (protocol: StorageInspectorProtocol) => Promise<R>): Promise<R> => {
        const worker = new Worker(new URL("./storage-worker.ts", import.meta.url), {type: "module"})
        const protocol = Communicator.sender<StorageInspectorProtocol>(Messenger.for(worker, "storage worker (main side)").channel("storage"),
            router => new class implements StorageInspectorProtocol {
                scan(catalogue: string, added: string, builds: ReadonlyArray<[string, UUID.String]>, walkProgress: Procedure<int>, scanProgress: Procedure<unitValue>): Promise<StorageScan.Report> {
                    return router.dispatchAndReturn(this.scan, catalogue, added, builds, walkProgress, scanProgress)
                }
                scanSampleFormats(progress: Procedure<unitValue>): Promise<SampleFormats.Report> {
                    return router.dispatchAndReturn(this.scanSampleFormats, progress)
                }
            })
        return job(protocol).finally(() => worker.terminate())
    }

    export const scan = (walkProgress: Procedure<int>, scanProgress: Procedure<unitValue>): Promise<StorageScan.Report> => {
        const catalogue = PluginCatalogue.json()
        const added = PluginCatalogue.addedJson()
        return run(protocol => protocol.scan(catalogue, added, Array.from(PluginBindings.all()), walkProgress, scanProgress))
    }

    export const scanSampleFormats = (progress: Procedure<unitValue>): Promise<SampleFormats.Report> =>
        run(protocol => protocol.scanSampleFormats(progress))

    // sizes only, no decoding, so it walks on the main thread without the worker
    export const folderSize = async (path: string): Promise<int> => {
        const folder = await path.split("/").reduce((parent, segment) =>
            parent.then(handle => handle.getDirectoryHandle(segment)), navigator.storage.getDirectory())
        return StorageWalk.totalSize((await StorageWalk.walk(folder, EmptyProcedure)).files)
    }
}
