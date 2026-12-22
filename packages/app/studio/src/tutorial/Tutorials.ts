import {isNull, Option, RuntimeNotifier, tryCatch} from "@opendaw/lib-std"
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

    // marks it as done in the member's lists on the community
    export const reportDone = async (uuid: string): Promise<void> => {
        const connection = CommunityConnection.current.unwrapOrNull()
        if (isNull(connection)) {return}
        const {status, error} = await Promises.tryCatch(Promises.guardedRetry(
            () => CommunityTutorialAPI.get().done(uuid, connection), (_, count) => count < 3))
        if (status === "resolved") {return}
        console.warn(error)
        RuntimeNotifier.notify({message: "The community could not mark this tutorial as done.", icon: "Warning"})
    }

    const read = (json: unknown, page: string): TutorialLoading => {
        const parsed = tryCatch(() => TutorialFile.parse(json))
        if (parsed.status === "success") {return {type: "loaded", tutorial: parsed.value, page}}
        console.warn(parsed.error)
        return {type: "outdated"}
    }
}
