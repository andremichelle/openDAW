import {isDefined, Optional} from "@opendaw/lib-std"
import {WclapBundle, WclapBundleFile} from "@opendaw/studio-adapters"
import {WclapStorage} from "./WclapStorage"
import {TarArchives} from "../plugins/TarArchives"

// A WCLAP bundle is a `.tar.gz` holding `module.wasm` plus GUI files, fetched once per url and kept in memory.
// A bare `.wasm` (no GUI) counts as a bundle holding only `module.wasm`.
export namespace WclapBundles {
    const cache = new Map<string, Promise<WclapBundle>>()

    export const fetch = (url: string): Promise<WclapBundle> => {
        const cached = cache.get(url)
        if (isDefined(cached)) {return cached}
        const archive: Promise<ArrayBuffer> = WclapStorage.isLocal(url)
            ? WclapStorage.load(url)
            : globalThis.fetch(url).then(response => {
                if (!response.ok) {throw new Error(`${url}: ${response.status}`)}
                return response.arrayBuffer()
            })
        return unpack(url, archive)
    }

    // makes an archive that is not stored yet resolvable under its url, so it can be described before storing
    export const register = (url: string, archive: ArrayBuffer): Promise<WclapBundle> =>
        unpack(url, Promise.resolve(archive))

    const unpack = (url: string, archive: Promise<ArrayBuffer>): Promise<WclapBundle> => {
        const promise = archive.then(async (bytes): Promise<WclapBundle> => {
            if (isWasm(bytes)) {return {files: [{path: "module.wasm", bytes: new Uint8Array(bytes)}]}}
            return {files: stripRoot(await TarArchives.unpack(bytes))}
        })
        promise.catch(() => cache.delete(url))
        cache.set(url, promise)
        return promise
    }

    // the wasm magic `\0asm`
    export const isWasm = (bytes: ArrayBuffer): boolean => {
        const head = new Uint8Array(bytes, 0, Math.min(4, bytes.byteLength))
        return head.length === 4 && head[0] === 0x00 && head[1] === 0x61 && head[2] === 0x73 && head[3] === 0x6D
    }

    export const file = (bundle: WclapBundle, path: string): Optional<WclapBundleFile> =>
        bundle.files.find(file => file.path === path)

    // Archives wrap the bundle in one top directory (`basics.wclap/module.wasm`), drop it
    const stripRoot = (files: Array<WclapBundleFile>): Array<WclapBundleFile> => {
        const roots = new Set(files.map(({path}) => path.split("/")[0]))
        if (roots.size !== 1 || files.some(({path}) => !path.includes("/"))) {return files}
        return files.map(({path, bytes}) => ({path: path.substring(path.indexOf("/") + 1), bytes}))
    }
}
