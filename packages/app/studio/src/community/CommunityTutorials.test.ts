import {afterEach, beforeAll, beforeEach, describe, expect, it, vi} from "vitest"
import dubTechno from "@/tutorial/fixtures/dub-techno.json"
import {CommunityTutorialIndex} from "./CommunityTutorialIndex"
import {CommunityLink} from "./CommunityLink"

const uuid = "740a9318-9e11-4b34-b791-317fc5a30dab"
const root = `${CommunityLink.SiteOrigin}/api/publish/tutorials/`

const entry = (overrides: Record<string, unknown> = {}) => ({
    uuid, name: "A dub techno loop", description: "Beat, chord and bass.",
    author: {handle: "andremichelle", displayName: "André"}, parts: 10, minutes: 15,
    page: `${CommunityLink.SiteOrigin}/@andremichelle/tutorials/a-dub-techno-loop`,
    file: `${root}file/abc.json`, preview: `${root}preview/abc.flac`, modified: 1, ...overrides
})

describe("CommunityTutorialIndex", () => {
    it("reads the entries and skips the ones it does not understand", () => {
        const tutorials = CommunityTutorialIndex.parse({version: 1, tutorials: [entry(), entry({uuid: "1"}), entry({parts: 0}), entry({page: "javascript:alert(1)"}), null]})
        expect(tutorials).toEqual([entry()])
    })

    it("refuses an index of another version", () => {
        expect(() => CommunityTutorialIndex.parse({version: 2, tutorials: []})).toThrow()
    })
})

describe("Tutorials from the community", () => {
    const answers = new Map<string, () => Response>()
    const requests: Array<{ url: string, headers: unknown, method?: string }> = []
    const load = async () => {
        vi.stubGlobal("AudioWorkletNode", class {})
        vi.stubGlobal("window", globalThis)
        vi.stubGlobal("addEventListener", () => {})
        const [{Tutorials}, {CommunityTutorialAPI}, {CommunityTutorialShare}, {CommunityConnection}] = await Promise.all([
            import("@/tutorial/Tutorials"), import("./CommunityTutorialAPI"), import("./CommunityTutorialShare"), import("./CommunityConnection")])
        return {Tutorials, CommunityTutorialAPI, CommunityTutorialShare, CommunityConnection}
    }
    let modules: Awaited<ReturnType<typeof load>>
    beforeAll(async () => {modules = await load()})
    beforeEach(() => {
        modules.CommunityTutorialAPI.get().forget()
        answers.clear()
        requests.length = 0
        vi.spyOn(console, "warn").mockImplementation(() => {})
        vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
            requests.push({url, headers: init?.headers, method: init?.method})
            return answers.get(url)?.() ?? new Response("", {status: 404})
        })
    })
    afterEach(() => {vi.restoreAllMocks()})

    it("loads one by its id", async () => {
        answers.set(`${root}index.json`, () => Response.json({version: 1, tutorials: [entry()]}))
        answers.set(`${root}file/abc.json`, () => Response.json(dubTechno))
        const loading = await modules.Tutorials.load(uuid)
        if (loading.type !== "loaded") {return expect.unreachable(loading.type)}
        expect(loading.tutorial).toEqual(dubTechno)
        expect(loading.page).toBe(entry().page)
    })

    it("gives up on a file that never arrives", async () => {
        const signals = new Array<AbortSignal>()
        vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
            const controller = new AbortController()
            signals.push(controller.signal)
            if (signals.length === 2) {queueMicrotask(() => controller.abort(new Error("timeout")))}
            return controller.signal
        })
        vi.stubGlobal("fetch", (url: string, {signal}: { signal?: AbortSignal } = {}) => url.endsWith("index.json")
            ? Promise.resolve(Response.json({version: 1, tutorials: [entry()]}))
            : new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason))))
        expect(await modules.Tutorials.load(uuid)).toEqual({type: "unreachable"})
        expect(signals).toHaveLength(2)
    })

    it("tells a missing one, one for a newer studio and a community out of reach apart", async () => {
        expect(await modules.Tutorials.load(uuid)).toEqual({type: "unreachable"})
        answers.set(`${root}index.json`, () => Response.json({version: 1, tutorials: [entry()]}))
        expect(await modules.Tutorials.load("other")).toEqual({type: "missing"})
        expect(await modules.Tutorials.load(uuid)).toEqual({type: "unreachable"})
        answers.set(`${root}file/abc.json`, () => Response.json({...dubTechno, version: 2}))
        expect(await modules.Tutorials.load(uuid)).toEqual({type: "outdated"})
    })

    it("asks again after a failure and keeps an answer", async () => {
        const api = modules.CommunityTutorialAPI.get()
        await expect(api.list(null)).rejects.toThrow()
        answers.set(`${root}index.json`, () => Response.json({version: 1, tutorials: [entry()]}))
        expect(await api.list(null)).toHaveLength(1)
        expect(await api.list(null)).toHaveLength(1)
        expect(requests).toHaveLength(2)
    })

    it("never sends the token to another address", async () => {
        const connection: CommunityLink.Connection = {token: "secret", apiBase: CommunityLink.SiteOrigin, handle: "andremichelle"}
        const foreign = entry({file: "https://example.com/api/publish/tutorials/file/abc.json", preview: "https://example.com/a.flac"})
        const [tutorial] = CommunityTutorialIndex.parse({version: 1, tutorials: [foreign]})
        const api = modules.CommunityTutorialAPI.get()
        expect(() => api.file(tutorial, connection)).toThrow("another address")
        expect(() => api.preview(tutorial, connection)).toThrow("another address")
        expect(requests).toEqual([])
    })

    it("reports a finished tutorial with the member's token, and nothing without a connection", async () => {
        await modules.Tutorials.reportDone(uuid)
        expect(requests).toEqual([])
        modules.CommunityConnection.current.wrap({token: "secret", apiBase: CommunityLink.SiteOrigin, handle: "andremichelle"})
        answers.set(`${root}${uuid}/done`, () => new Response(null, {status: 204}))
        await modules.Tutorials.reportDone(uuid)
        modules.CommunityConnection.current.clear()
        expect(requests).toEqual([{url: `${root}${uuid}/done`, headers: {Authorization: "Bearer secret"}, method: "POST"}])
    })

    it("checks what an agent wants to publish", () => {
        const {parse} = modules.CommunityTutorialShare
        expect(parse({tutorial: dubTechno, description: " Beat and bass. "})).toMatchObject({description: "Beat and bass."})
        expect(() => parse({tutorial: dubTechno, description: " "})).toThrow("description")
        expect(() => parse({tutorial: {...dubTechno, chapters: []}, description: "Text"})).toThrow("at chapters")
        expect(() => parse({tutorial: dubTechno, description: "Text", replaces: "1"})).toThrow("replaces")
    })
})
