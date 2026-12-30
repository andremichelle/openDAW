import {afterAll, beforeAll, describe, expect, it, vi} from "vitest"
import {Errors} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {ReplacedByOdplugs, WclapCatalog} from "./WclapCatalog"
import {OpenWclapAPI} from "./OpenWclapAPI"
import {CommunityAPI} from "./CommunityAPI"
import {WclapIndex} from "./WclapIndex"

const Cloud = "11111111-1111-4111-8111-111111111111"
const CloudDropped = "22222222-2222-4222-8222-222222222222"
const Community = "33333333-3333-4333-8333-333333333333"
const CommunityDropped = "44444444-4444-4444-8444-444444444444"
const Unknown = "55555555-5555-4555-8555-555555555555"
const Site = "66666666-6666-4666-8666-666666666666"
const CloudFirst = "88888888-8888-4888-8888-888888888888"
const SiteDropped = "77777777-7777-4777-8777-777777777777"

const entry = (uuid: string, supersedes: ReadonlyArray<string>) => ({
    uuid, name: uuid, size: 4, url: "", credits: "", license: "MIT",
    plugins: [{clapId: "test", name: "Test", vendor: "Test", description: "", features: []}], supersedes
})

// the index lists only the latest build of each plugin, the files of the builds it superseded stay on the server
const routes: Record<string, string> = {
    [OpenWclapAPI.IndexFile]: JSON.stringify({version: 1, folders: [{name: "Cloud", wclaps: [entry(Cloud, [CloudDropped, CloudFirst])]}]}),
    [CommunityAPI.WclapsIndexFile]: JSON.stringify({version: 1, folders: [{name: "Community", wclaps: [entry(Community, [CommunityDropped])]}]}),
    [`${OpenWclapAPI.FileRoot}/${Cloud}.wclap`]: "cloud",
    [`${OpenWclapAPI.FileRoot}/${CloudDropped}.wclap`]: "cloud-dropped",
    [`${CommunityAPI.FileRoot}/wclaps/${Community}.wclap`]: "community",
    [`${CommunityAPI.FileRoot}/wclaps/${CommunityDropped}.wclap`]: "community-dropped",
    // the plugins members upload on the openDAW Community: the same folder name, merged into the Commons' folder
    [CommunityAPI.SiteWclapsIndexFile]: JSON.stringify({version: 1, folders: [{name: "Community", wclaps: [entry(Site, [SiteDropped])]}]}),
    [`${CommunityAPI.SiteRoot}/wclaps/${Site}.wclap`]: "site",
    [`${CommunityAPI.SiteRoot}/wclaps/${SiteDropped}.wclap`]: "site-dropped"
}

const requested: Array<string> = []
const inits: Map<string, RequestInit | undefined> = new Map()
const hooks: { onRequest: (url: string) => void } = {onRequest: () => {}}

const text = async (archive: Promise<ArrayBuffer>): Promise<string> => new TextDecoder().decode(await archive)

describe("WclapIndex.listed", () => {
    const index = WclapIndex.schema.parse({
        version: 1, folders: [
            {name: "Mixed", wclaps: [entry(Cloud, []), {...entry(CloudDropped, []), hidden: true}]},
            {name: "Emptied", wclaps: [{...entry(Community, [CommunityDropped]), hidden: true}]},
            {name: "Outer", folders: [
                {name: "Emptied", wclaps: [{...entry(Site, []), hidden: true}]}, {name: "Kept", wclaps: [entry(Unknown, [])]}
            ]}
        ]
    })
    it("an entry without the field is offered", () => {
        expect(WclapIndex.flatten(index).find(({uuid}) => uuid === Cloud)?.hidden).toBe(false)
    })
    it("leaves out hidden bundles and the folders they leave empty", () => {
        const listed = WclapIndex.listed(index)
        expect(WclapIndex.flatten(listed).map(({uuid}) => uuid)).toEqual([Cloud, Unknown])
        expect(listed.folders.map(({name}) => name)).toEqual(["Mixed", "Outer"])
        expect(listed.folders[1].folders?.map(({name}) => name)).toEqual(["Kept"])
    })
    it("hides the bundles odPlugs replaced, in inner folders too, and keeps them for the projects using them", () => {
        const [replaced] = ReplacedByOdplugs
        const hidden = WclapIndex.hide(WclapIndex.schema.parse({
            version: 1, folders: [{name: "Outer", wclaps: [entry(Cloud, [])], folders: [{name: "Inner", wclaps: [entry(replaced, [])]}]}]
        }), ReplacedByOdplugs)
        expect(WclapIndex.flatten(WclapIndex.listed(hidden)).map(({uuid}) => uuid)).toEqual([Cloud])
        expect(WclapIndex.flatten(hidden).map(({uuid}) => uuid)).toEqual([Cloud, replaced])
    })
    it("the full index still knows hidden bundles and what they supersede", () => {
        expect(WclapIndex.flatten(index).find(({supersedes}) => supersedes.includes(CommunityDropped))?.uuid).toBe(Community)
    })
})

describe("CommunityAPI.merge", () => {
    it("keeps the author's word and the measurement of the one that has them", () => {
        const measured = [{uuid: CommunityDropped, status: "same" as const, reason: ""}]
        const bare = {...entry(Community, [CommunityDropped]), changes: "", compatible: null, measured: []}
        const told = {...bare, changes: "Less noise", compatible: true, measured}
        const folder = (each: typeof bare | typeof told) => ({version: 1 as const, folders: [{name: "Community", wclaps: [each]}]})
        ;[[bare, told], [told, bare]].forEach(([first, second]) => {
            const [{changes, compatible, measured: kept}] = WclapIndex.flatten(CommunityAPI.merge(folder(first), folder(second)))
            expect([changes, compatible, kept]).toEqual(["Less noise", true, measured])
        })
    })
    const indexOf = (...wclaps: ReadonlyArray<object>) =>
        WclapIndex.schema.parse({version: 1, folders: [{name: "Community", wclaps}]})
    it("offers a build the Commons hides when the site lists it too, knowing the older builds of both", () => {
        const merged = CommunityAPI.merge(indexOf({...entry(Community, [CommunityDropped]), hidden: true}),
            indexOf(entry(Community, [SiteDropped])))
        const listed = WclapIndex.flatten(WclapIndex.listed(merged))
        expect(listed.map(({uuid}) => uuid)).toEqual([Community])
        expect(listed[0].supersedes).toEqual([CommunityDropped, SiteDropped])
    })
    it("keeps a build hidden that only the Commons lists", () => {
        const merged = CommunityAPI.merge(indexOf({...entry(Community, []), hidden: true}), indexOf(entry(Site, [])))
        expect(WclapIndex.flatten(WclapIndex.listed(merged)).map(({uuid}) => uuid)).toEqual([Site])
    })
})

describe("WclapCatalog.load", () => {
    beforeAll(() => {
        vi.stubGlobal("fetch", async (input: string, init?: RequestInit): Promise<Response> => {
            const url = input.split("?")[0]
            requested.push(url)
            inits.set(url, init)
            hooks.onRequest(url)
            init?.signal?.throwIfAborted()
            const body = routes[url]
            return body === undefined ? new Response("missing", {status: 404}) : new Response(body, {status: 200})
        })
    })
    afterAll(() => vi.unstubAllGlobals())
    it("lists what a build replaced from the oldest on, whichever way the server lists it", async () => {
        const entries = await WclapCatalog.get().all()
        expect(entries.find(({uuid}) => uuid === Cloud)?.supersedes).toEqual([CloudFirst, CloudDropped])
    })
    it("loads listed builds from where they are published", async () => {
        expect(await text(WclapCatalog.get().load(Cloud))).toBe("cloud")
        expect(await text(WclapCatalog.get().load(Community))).toBe("community")
    })
    it("lists the site's plugins in the Commons' Community folder, and loads them from the site without credentials", async () => {
        const {community} = await WclapCatalog.get().trees()
        expect(community.folders.map(folder => folder.name)).toEqual(["Community"])
        expect(community.folders[0].wclaps?.map(each => each.uuid)).toEqual([Community, Site])
        expect(await text(WclapCatalog.get().load(Site))).toBe("site")
        expect(await text(WclapCatalog.get().load(SiteDropped))).toBe("site-dropped")
        const init = inits.get(`${CommunityAPI.SiteRoot}/wclaps/${Site}.wclap`)
        expect(init?.credentials).toBe("omit")
        expect(init?.headers).toBeUndefined()
    })
    it("loads a superseded cloud build that left the index", async () => {
        expect(await text(WclapCatalog.get().load(CloudDropped))).toBe("cloud-dropped")
    })
    it("loads a superseded community build that left the index", async () => {
        expect(await text(WclapCatalog.get().load(CommunityDropped))).toBe("community-dropped")
    })
    it("rejects an id that is on neither server, asking each once", async () => {
        requested.length = 0
        await expect(WclapCatalog.get().load(Unknown)).rejects.toThrow("HTTP 404")
        expect(requested.filter(url => url.includes(Unknown))).toEqual([
            `${OpenWclapAPI.FileRoot}/${Unknown}.wclap`,
            `${CommunityAPI.FileRoot}/wclaps/${Unknown}.wclap`,
            `${CommunityAPI.SiteRoot}/wclaps/${Unknown}.wclap`
        ])
    })
    it("a cancelled download rejects as aborted, without retries or asking the other server", async () => {
        const controller = new AbortController()
        hooks.onRequest = url => {if (url.endsWith(".wclap")) {controller.abort(Errors.AbortError)}}
        requested.length = 0
        const result = await Promises.tryCatch(WclapCatalog.get().load(CloudDropped, undefined, controller.signal))
        hooks.onRequest = () => {}
        expect(result.status === "rejected" && Errors.isAbort(result.error)).true
        expect(requested.filter(url => url.endsWith(".wclap"))).toEqual([`${OpenWclapAPI.FileRoot}/${CloudDropped}.wclap`])
    })
})
