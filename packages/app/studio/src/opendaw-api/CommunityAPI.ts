import {Errors, Lazy, Option, Progress, UUID} from "@opendaw/lib-std"
import {network, Promises} from "@opendaw/lib-runtime"
import {ScriptPreamble} from "@opendaw/studio-scripting"
import {HttpStatus, retryTransient} from "./HttpRetry"
import {OpenDAWHeaders} from "./OpenDAWHeaders"
import {CommunityIndex, CommunityScript, CommunityScriptIndex, CommunityScriptTarget} from "./CommunityIndex"
import {WclapIndex, WclapIndexFolder} from "./WclapIndex"
import {OdplugIndex, OdplugIndexEntry} from "./OdplugIndex"
import {CommunityLink} from "@/community/CommunityLink"

export class CommunityAPI {
    static readonly FileRoot = "https://assets.opendaw.studio/community"
    static readonly ScriptsIndexFile = `${CommunityAPI.FileRoot}/scripts/index.json`
    static readonly WclapsIndexFile = `${CommunityAPI.FileRoot}/wclaps/index.json`
    // the plugins members upload on the openDAW Community, in the same shape (the community's /api/studio/wclaps);
    // asked anonymously, without openDAW's own credentials
    static readonly SiteRoot = `${import.meta.env.DEV ? CommunityLink.DevOrigin : CommunityLink.ReleaseOrigin}/api/studio`
    static readonly SiteWclapsIndexFile = `${CommunityAPI.SiteRoot}/wclaps/index.json`
    static readonly SiteOdplugsIndexFile = `${CommunityAPI.SiteRoot}/odplugs/index.json`
    static readonly SiteRequest: RequestInit = {method: "GET", credentials: "omit"}

    // the Commons' folders and the site's as one tree: a folder of the same name is one folder (both say "Community")
    static merge(...indexes: ReadonlyArray<WclapIndex>): WclapIndex {
        const mergeFolders = (folders: ReadonlyArray<WclapIndexFolder>): ReadonlyArray<WclapIndexFolder> => {
            const byName = new Map<string, Array<WclapIndexFolder>>()
            folders.forEach(folder => byName.set(folder.name, [...(byName.get(folder.name) ?? []), folder]))
            return Array.from(byName, ([name, same]) => {
                const seen = new Set<string>()
                const wclaps = same.flatMap(folder => folder.wclaps ?? []).filter(entry => !seen.has(entry.uuid) && seen.add(entry.uuid))
                const inner = mergeFolders(same.flatMap(folder => folder.folders ?? []))
                return {name, ...(inner.length > 0 ? {folders: inner} : {}), ...(wclaps.length > 0 ? {wclaps} : {})}
            })
        }
        return {version: 1, folders: mergeFolders(indexes.flatMap(index => index.folders))}
    }

    @Lazy
    static get(): CommunityAPI {return new CommunityAPI()}

    // only a fetched index is kept: a failed fetch (memoizeAsync forgets rejections) is tried again next time
    readonly #scripts: () => Promise<CommunityScriptIndex> = Promises.memoizeAsync(() =>
        retryTransient(() => fetch(`${CommunityAPI.ScriptsIndexFile}?v=${Date.now()}`, {...OpenDAWHeaders, cache: "no-cache"})
            .then(response => response.ok ? response.json() : Promise.reject(new HttpStatus(response.status))), 3)
            .then(json => CommunityIndex.parseScripts(json)))

    readonly #commons: () => Promise<WclapIndex> = Promises.memoizeAsync(() =>
        retryTransient(() => fetch(`${CommunityAPI.WclapsIndexFile}?v=${Date.now()}`, {...OpenDAWHeaders, cache: "no-cache"})
            .then(response => response.ok ? response.json() : Promise.reject(new HttpStatus(response.status))), 3)
            .then(json => WclapIndex.schema.parse(json)))

    readonly #site: () => Promise<WclapIndex> = Promises.memoizeAsync(() =>
        retryTransient(() => fetch(`${CommunityAPI.SiteWclapsIndexFile}?v=${Date.now()}`, {...CommunityAPI.SiteRequest, cache: "no-cache"})
            .then(response => response.ok ? response.json() : Promise.reject(new HttpStatus(response.status))), 3)
            .then(json => WclapIndex.schema.parse(json)))

    readonly #odplugs: () => Promise<OdplugIndex> = Promises.memoizeAsync(() =>
        retryTransient(() => fetch(`${CommunityAPI.SiteOdplugsIndexFile}?v=${Date.now()}`, {...CommunityAPI.SiteRequest, cache: "no-cache"})
            .then(response => response.ok ? response.json() : Promise.reject(new HttpStatus(response.status))), 3)
            .then(json => OdplugIndex.schema.parse(json)))

    // which server lists a bundle (its build and the ones it superseded), from the indexes fetched so far
    readonly #onSite: Set<string> = new Set()
    // one unreachable server leaves the other's plugins listed; each index is kept once fetched, a failed one is asked
    // again next time (memoizeAsync forgets rejections)
    readonly #wclaps = async (): Promise<WclapIndex> => {
        const [commons, site] = await Promise.all([
            this.#commons().catch(() => WclapIndex.Empty), this.#site().catch(() => WclapIndex.Empty)])
        WclapIndex.flatten(site).forEach(({uuid, supersedes}) => [uuid, ...supersedes].forEach(id => this.#onSite.add(id)))
        return CommunityAPI.merge(commons, site)
    }

    private constructor() {}

    // the community WebCLAPs: the opendaw-commons CI's and the ones members upload on the openDAW Community, same
    // format and naming as the cloud ones
    wclaps(): Promise<WclapIndex> {return this.#wclaps().catch(() => WclapIndex.Empty)}

    // from the server that lists it; an id neither lists (a build that left both) is asked from the Commons, then the site
    loadWclap(uuid: string, progress: Progress.Handler = Progress.Empty, signal?: AbortSignal): Promise<ArrayBuffer> {
        const fromCommons = () => this.#download(`${CommunityAPI.FileRoot}/wclaps/${uuid}.wclap`, OpenDAWHeaders, progress, signal)
        const fromSite = () => this.#download(`${CommunityAPI.SiteRoot}/wclaps/${uuid}.wclap`, CommunityAPI.SiteRequest, progress, signal)
        if (this.#onSite.has(uuid)) {return fromSite()}
        return fromCommons().catch(reason => Errors.isAbort(reason) ? Promise.reject(reason) : fromSite())
    }

    // the odPlugs members share on the openDAW Community; a failed fetch rejects, so the tab can say so and try again
    odplugs(): Promise<OdplugIndex> {return this.#odplugs()}

    // the .odplug of a listed version, its bytes checked against its id
    async loadOdplug(entry: OdplugIndexEntry, progress: Progress.Handler = Progress.Empty, signal?: AbortSignal): Promise<ArrayBuffer> {
        const archive = await this.#download(`${CommunityAPI.SiteRoot}/odplugs/${entry.uuid}.odplug`, CommunityAPI.SiteRequest, progress, signal)
        if (UUID.toString(await UUID.sha256(archive)) !== entry.uuid.toLowerCase()) {
            throw new Error(`The file of ${entry.name} arrived damaged. Try again.`)
        }
        return archive
    }

    #download(url: string, init: RequestInit, progress: Progress.Handler, signal?: AbortSignal): Promise<ArrayBuffer> {
        return retryTransient(() => fetch(url, {...init, signal})
            .then(response => response.ok
                ? network.progress(progress)(response).arrayBuffer()
                : Promise.reject(new HttpStatus(response.status))), 4)
    }

    // a missing or broken index is an empty catalogue, the editors work without it
    scripts(): Promise<CommunityScriptIndex> {return this.#scripts().catch(() => CommunityIndex.EmptyScripts)}

    async scriptsFor(target: CommunityScriptTarget): Promise<ReadonlyArray<CommunityScript>> {
        return (await this.scripts()).scripts.filter(entry => entry.target === target)
    }

    screenshotOf(entry: CommunityScript): Option<string> {
        return Option.wrap(entry.screenshot).map(name => `${CommunityAPI.FileRoot}/scripts/${name}`)
    }

    loadSource(entry: CommunityScript): Promise<string> {
        return retryTransient(() => fetch(`${CommunityAPI.FileRoot}/scripts/${entry.url}`, OpenDAWHeaders)
            .then(response => response.ok ? response.text() : Promise.reject(new HttpStatus(response.status))), 4)
            .then(source => entry.target === "project" ? ScriptPreamble.strip(source) : source)
    }
}
