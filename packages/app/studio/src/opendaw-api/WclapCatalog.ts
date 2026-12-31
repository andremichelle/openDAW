import {Errors, Lazy, Option, Progress} from "@opendaw/lib-std"
import {CommunityAPI} from "./CommunityAPI"
import {OpenWclapAPI} from "./OpenWclapAPI"
import {WclapIndex, WclapIndexEntry, WclapIndexFolder} from "./WclapIndex"

// The published builds that openDAW's odPlugs on the Community replaced: not offered any more, projects still load them
export const ReplacedByOdplugs: ReadonlySet<string> = new Set([
    "ba45a648-049a-4ed2-8769-7910cd991e1e", // Helm
    "cbce010f-ca0f-4807-97b5-0b86cb0991d7", // OB-Xf
    "6fec82d3-cd6b-4575-99d6-1507c654cf71", // Odin2
    "1d87493a-1a05-440f-9808-47c60cce2918", // ProTracker
    "2f624667-d640-4dc2-8c66-0ed6b09e8ea2", // Radar
    "43285f65-0e01-4a8b-ab2f-a96437d38de4", // Six Sines
    "cf31fb65-736e-4299-9f1f-bd11fa184dab" // Xenon
])

const hasContent = (folder: WclapIndexFolder): boolean =>
    (folder.wclaps?.length ?? 0) > 0 || (folder.folders ?? []).some(hasContent)

// the cloud WebCLAPs and the community ones as one catalogue, a bundle loads from where it is published
export class WclapCatalog {
    @Lazy
    static get(): WclapCatalog {return new WclapCatalog()}

    private constructor() {}

    async trees(): Promise<{ cloud: WclapIndex, community: WclapIndex }> {
        const [cloud, community] = await Promise.all([OpenWclapAPI.get().tree(), CommunityAPI.get().wclaps()])
        return {
            cloud: WclapIndex.hide(cloud, ReplacedByOdplugs),
            community: WclapIndex.hide({...community, folders: community.folders.filter(hasContent)}, ReplacedByOdplugs)
        }
    }

    async tree(): Promise<WclapIndex> {
        const {cloud, community} = await this.trees()
        return {version: 1, folders: [...cloud.folders, ...community.folders]}
    }

    async all(): Promise<ReadonlyArray<WclapIndexEntry>> {return WclapIndex.flatten(await this.tree())}

    async find(uuid: string): Promise<Option<WclapIndexEntry>> {
        return Option.wrap((await this.all()).find(entry => entry.uuid === uuid))
    }

    async successorOf(uuid: string): Promise<Option<WclapIndexEntry>> {
        return Option.wrap((await this.all()).find(entry => entry.supersedes.includes(uuid)))
    }

    // a superseded build left the index but its file stays, so an unlisted id is asked from both servers
    async load(uuid: string, progress: Progress.Handler = Progress.Empty, signal?: AbortSignal): Promise<ArrayBuffer> {
        const [cloud, community] = await Promise.all([OpenWclapAPI.get().all(),
            CommunityAPI.get().wclaps().then(WclapIndex.flatten)])
        signal?.throwIfAborted()
        if (community.some(entry => entry.uuid === uuid)) {return CommunityAPI.get().loadWclap(uuid, progress, signal)}
        if (cloud.some(entry => entry.uuid === uuid)) {return OpenWclapAPI.get().load(uuid, progress, signal)}
        return OpenWclapAPI.get().load(uuid, progress, signal).catch(reason => Errors.isAbort(reason)
            ? Promise.reject(reason) : CommunityAPI.get().loadWclap(uuid, progress, signal))
    }
}
