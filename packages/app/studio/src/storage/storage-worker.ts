import {EmptyProcedure, int, Procedure, unitValue, UUID} from "@opendaw/lib-std"
import {Communicator, Messenger} from "@opendaw/lib-runtime"
import {StorageWalk} from "@opendaw/lib-fusion"
import {StorageInspectorProtocol} from "./StorageInspectorProtocol"
import {StorageScan} from "@opendaw/studio-core/StorageScan"
import {PluginBindings, PluginCatalogue} from "@opendaw/studio-adapters"
import {SampleFormats} from "./SampleFormats"

const fileOf = async (root: FileSystemDirectoryHandle, path: string): Promise<File> => {
    const segments = path.split("/")
    const folder = await segments.slice(0, -1)
        .reduce((parent, segment) => parent.then(handle => handle.getDirectoryHandle(segment)), Promise.resolve(root))
    return (await folder.getFileHandle(segments[segments.length - 1])).getFile()
}

const read = (root: FileSystemDirectoryHandle) => async (path: string): Promise<Uint8Array> =>
    new Uint8Array(await (await fileOf(root, path)).arrayBuffer())

const head = (root: FileSystemDirectoryHandle) => async (path: string, bytes: int): Promise<Uint8Array> =>
    new Uint8Array(await (await fileOf(root, path)).slice(0, bytes).arrayBuffer())

Communicator.executor(Messenger.for(self as unknown as Parameters<typeof Messenger.for>[0], "storage worker (worker side)").channel("storage"), new class implements StorageInspectorProtocol {
    async scan(catalogue: string, added: string, builds: ReadonlyArray<[string, UUID.String]>, walkProgress: Procedure<int>, scanProgress: Procedure<unitValue>): Promise<StorageScan.Report> {
        PluginCatalogue.install(JSON.parse(catalogue))
        PluginCatalogue.installAdded(added)
        builds.forEach(([id, build]) => PluginBindings.bind(id, build))
        const root = await navigator.storage.getDirectory()
        return StorageScan.scan(await StorageWalk.walk(root, walkProgress), read(root), scanProgress)
    }

    async scanSampleFormats(progress: Procedure<unitValue>): Promise<SampleFormats.Report> {
        const root = await navigator.storage.getDirectory()
        const {files} = await StorageWalk.walk(root, EmptyProcedure)
        return SampleFormats.scan(files, head(root), read(root), progress)
    }
})
