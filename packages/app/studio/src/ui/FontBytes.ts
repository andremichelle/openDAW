import {Nullable} from "@opendaw/lib-std"
import {Fonts} from "@/ui/Fonts"

// The house font as bytes, for sandboxed frames that may not load it from a URL (plans/done/script-views.md, section 2)
export namespace FontBytes {
    export type Entry = { readonly weight: number, readonly bytes: ArrayBuffer }

    const cache: { bytes: Nullable<Promise<ReadonlyArray<Entry>>> } = {bytes: null}

    export const load = (): Promise<ReadonlyArray<Entry>> => cache.bytes ??= Promise.all(
        [Fonts.Rubik, Fonts.RubikBold].map(font => fetch(String(font.src))
            .then(response => response.arrayBuffer())
            .then(bytes => ({weight: Number(font["font-weight"]), bytes}))))
}
