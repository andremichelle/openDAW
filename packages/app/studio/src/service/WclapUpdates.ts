import {isDefined, Progress} from "@opendaw/lib-std"
import {WclapStorage} from "@opendaw/studio-core"
import {WclapCatalog} from "@/opendaw-api/WclapCatalog"
import {WclapLineage} from "@/service/WclapLineage"
import {WclapIndexEntry} from "@/opendaw-api/WclapIndex"

// Stored WebCLAP builds the catalogue has replaced by one this device does not have yet, without plugins it hides
export namespace WclapUpdates {
    export type Outdated = { readonly id: string, readonly successor: WclapIndexEntry }

    // a replaced build leaves the index, the newer entry keeps its id (and every older one) in supersedes
    export const find = async (): Promise<ReadonlyArray<Outdated>> => {
        const [stored, published, removed] = await Promise.all([WclapStorage.list(), WclapCatalog.get().all(), WclapStorage.tombstones()])
        // an older build that stayed for its projects does not bring a removed plugin back
        return published.filter(({uuid, hidden}) => !hidden && !stored.includes(uuid)).flatMap(successor => {
            if (WclapLineage.isRemoved(successor, stored, removed)) {return []}
            const id = successor.supersedes.find(id => stored.includes(id))
            return isDefined(id) ? [{id, successor}] : []
        })
    }

    // the build a catalogue lists, the older one stays for the projects using it
    export const fetch = async ({uuid, name}: WclapIndexEntry, progress: Progress.Handler = Progress.Empty, signal?: AbortSignal): Promise<string> => {
        if (await WclapStorage.exists(uuid)) {return WclapStorage.urlOf(uuid)}
        const url = await WclapStorage.store(await WclapCatalog.get().load(uuid, progress, signal))
        if (url === WclapStorage.urlOf(uuid)) {return url}
        await WclapStorage.discard(WclapStorage.idOf(url))
        throw new Error(`The file of ${name} arrived damaged. Try again.`)
    }
}
