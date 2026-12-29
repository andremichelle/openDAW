import {isDefined, Option, Optional} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {PluginCatalogue} from "@opendaw/studio-adapters"
import {PluginStorage} from "@opendaw/studio-core"
import {CommunityAPI} from "@/opendaw-api/CommunityAPI"
import {OdplugIndexEntry} from "@/opendaw-api/OdplugIndex"

// Installed odPlugs the openDAW Community shares another file of: a new version, or the same version uploaded again
export namespace OdplugUpdates {
    // installed: the version this session runs, none when the kept file did not load
    export type Outdated = { readonly entry: OdplugIndexEntry, readonly installed: Option<string> }

    export const find = async (): Promise<ReadonlyArray<Outdated>> => {
        const kept = await PluginStorage.storedAt()
        if (kept.size === 0) {return []}
        const {plugins} = await CommunityAPI.get().odplugs()
        const checked = await Promise.all(plugins.filter(({id}) => kept.has(id)).map(async entry => {
            const contentId = await Promises.tryCatch(PluginStorage.contentIdOf(entry.id))
            // a file that cannot be read is replaced by a sound one
            if (contentId.status === "resolved" && contentId.value === entry.uuid.toLowerCase()) {return []}
            const installed: Optional<string> = PluginCatalogue.added.find(({id}) => id === entry.id)?.version
            return isDefined(installed) && isNewer(installed, entry.version) ? [] : [{entry, installed: Option.wrap(installed)}]
        }))
        return checked.flat()
    }

    export const labelOf = ({entry: {version}, installed}: Outdated): string => installed.match({
        none: () => version,
        some: current => current === version ? `${version} (new file)` : `${current} → ${version}`
    })

    // a build of one's own that is ahead of the shared one is not outdated
    const isNewer = (version: string, than: string): boolean =>
        version.localeCompare(than, "en", {numeric: true}) > 0
}
