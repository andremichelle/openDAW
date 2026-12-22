import {Option, tryCatch} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {CommunityConnection} from "@/community/CommunityConnection"
import {CommunityTutorialAPI} from "@/community/CommunityTutorialAPI"
import {Tutorial} from "./Tutorial"
import {TutorialFile} from "./TutorialFile"

export type TutorialLoading =
    | { readonly type: "loaded", readonly tutorial: Tutorial, readonly page: string }
    | { readonly type: "missing" }
    | { readonly type: "unreachable" }
    // the community checked it, so only a newer studio understands it
    | { readonly type: "outdated" }

export namespace Tutorials {
    export const Route = "/tutorials"

    export const pathOf = (uuid: string): string => `${Route}/${uuid}`

    export const load = async (uuid: string): Promise<TutorialLoading> => {
        const connection = CommunityConnection.current.unwrapOrNull()
        const api = CommunityTutorialAPI.get()
        const loading = await Promises.tryCatch(api.list(connection)
            .then(entries => Option.wrap(entries.find(entry => entry.uuid === uuid))
                .match<Promise<TutorialLoading>>({
                    none: () => Promise.resolve({type: "missing"}),
                    some: entry => api.file(entry, connection).then(json => read(json, entry.page))
                })))
        if (loading.status === "rejected") {
            console.warn(loading.error)
            return {type: "unreachable"}
        }
        return loading.value
    }

    const read = (json: unknown, page: string): TutorialLoading => {
        const parsed = tryCatch(() => TutorialFile.parse(json))
        if (parsed.status === "success") {return {type: "loaded", tutorial: parsed.value, page}}
        console.warn(parsed.error)
        return {type: "outdated"}
    }
}
