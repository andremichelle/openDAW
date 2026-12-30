import {isDefined} from "@opendaw/lib-std"
import {WclapStorage} from "@opendaw/studio-core"
import {WclapIndexEntry} from "@/opendaw-api/WclapIndex"

// The builds of one WebCLAP plugin, a file does not say which one it replaced. Both catalogues list them from the oldest on
export namespace WclapLineage {
    type Builds = Pick<WclapIndexEntry, "uuid" | "supersedes">

    const of = ({uuid, supersedes}: Builds): ReadonlyArray<string> => [...supersedes, uuid]

    const newestStored = (builds: ReadonlyArray<string>, stored: ReadonlyArray<string>): number => builds.findLastIndex(id => stored.includes(id))

    // the plugin was removed when a build after the newest one here was deleted, what is here stayed for its projects
    export const isRemoved = (entry: Builds, stored: ReadonlyArray<string>, tombstones: WclapStorage.Tombstones): boolean => {
        const builds = of(entry)
        return builds.slice(newestStored(builds, stored) + 1).some(id => isDefined(tombstones[id]))
    }

    // the builds that are here for projects alone
    export const keptForProjects = (entry: Builds, stored: ReadonlyArray<string>, tombstones: WclapStorage.Tombstones): ReadonlyArray<string> => {
        const builds = of(entry)
        return isRemoved(entry, stored, tombstones) ? builds : builds.slice(0, Math.max(0, newestStored(builds, stored)))
    }

    export const olderThan = (entries: ReadonlyArray<Builds>, id: string): ReadonlyArray<string> =>
        entries.map(of).filter(builds => builds.includes(id)).flatMap(builds => builds.slice(0, builds.indexOf(id)))
}
