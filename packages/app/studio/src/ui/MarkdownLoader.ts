import {Promises} from "@opendaw/lib-runtime"
import {Option} from "@opendaw/lib-std"

type MarkdownModule = typeof import("@opendaw/studio-markdown")

// markdown-it is a chunk of its own, loaded with the first text it renders, a failed load is tried again by the next
export namespace MarkdownLoader {
    const loading: { module: Option<Promise<MarkdownModule>> } = {module: Option.None}

    export const load = (): Promise<MarkdownModule> => loading.module.unwrapOrElse(() => {
        const module = Promises.guardedRetry(() => import("@opendaw/studio-markdown"), (_reason, count) => count < 10)
        loading.module = Option.wrap(module)
        module.catch(() => loading.module = Option.None)
        return module
    })
}
