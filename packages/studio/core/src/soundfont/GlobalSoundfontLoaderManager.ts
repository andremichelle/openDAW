import {Progress, SortedSet, UUID} from "@opendaw/lib-std"
import {SoundfontLoader, SoundfontLoaderManager, SoundfontMetaData} from "@opendaw/studio-adapters"
import {DefaultSoundfontLoader} from "./DefaultSoundfontLoader"
import {SoundfontProvider} from "./SoundfontProvider"

export class GlobalSoundfontLoaderManager implements SoundfontLoaderManager, SoundfontProvider {
    readonly #provider: SoundfontProvider
    readonly #store: boolean
    readonly #loaders: SortedSet<UUID.Bytes, SoundfontLoader>

    // store false: soundfonts are fetched and kept in memory only, never read from or written to the browser's
    // storage (OPFS), for a page that only plays a project, as a preview on a website. Default true.
    constructor(provider: SoundfontProvider, options?: { readonly store?: boolean }) {
        this.#provider = provider
        this.#store = options?.store ?? true
        this.#loaders = UUID.newSet(loader => loader.uuid)
    }

    fetch(uuid: UUID.Bytes, progress: Progress.Handler): Promise<[ArrayBuffer, SoundfontMetaData]> {
        return this.#provider.fetch(uuid, progress)
    }

    remove(uuid: UUID.Bytes) {this.#loaders.removeByKey(uuid)}

    getOrCreate(uuid: UUID.Bytes): SoundfontLoader {
        return this.#loaders.getOrCreate(uuid, uuid => new DefaultSoundfontLoader(this, uuid))
    }

    isInUse(uuid: UUID.Bytes): boolean {return this.#loaders.hasKey(uuid)}

    get store(): boolean {return this.#store}

    invalidate(uuid: UUID.Bytes) {this.#loaders.opt(uuid).ifSome(loader => loader.invalidate())}
}