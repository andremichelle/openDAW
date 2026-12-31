import {isDefined} from "@opendaw/lib-std"
import {WclapBundle} from "@opendaw/studio-adapters"

export type WclapPageFile = { path: string, file: Blob }

export namespace WclapPageFiles {
    const cache = new WeakMap<WclapBundle, ReadonlyArray<WclapPageFile>>()

    export const of = (bundle: WclapBundle): ReadonlyArray<WclapPageFile> => {
        const cached = cache.get(bundle)
        if (isDefined(cached)) {return cached}
        const files = bundle.files.map(({path, bytes}) => ({path, file: new Blob([bytes])}))
        cache.set(bundle, files)
        return files
    }
}
