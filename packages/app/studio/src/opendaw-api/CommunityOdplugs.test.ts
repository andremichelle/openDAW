import {afterAll, beforeAll, describe, expect, it, vi} from "vitest"
import {UUID} from "@opendaw/lib-std"
import {CommunityAPI} from "./CommunityAPI"

// the odPlugs members share on the openDAW Community, as its /api/studio/odplugs/index.json lists them
const archive = new TextEncoder().encode("an odplug").buffer

describe("CommunityAPI odPlugs", () => {
    const routes: Record<string, BodyInit> = {}
    const inits: Map<string, RequestInit | undefined> = new Map()
    const entry = {
        uuid: "", id: "acme.tremolo", name: "Tremolo", version: "1.1.0", kind: "audio-effect", vendor: "Polinom",
        size: archive.byteLength, url: "https://opendaw.community/@polinom/plugins/tremolo",
        description: "Modulates the level of the signal with a sine", license: "MIT", supersedes: [],
        changes: "", compatible: null, measured: []
    }
    beforeAll(async () => {
        entry.uuid = UUID.toString(await UUID.sha256(archive))
        routes[CommunityAPI.SiteOdplugsIndexFile] = JSON.stringify({version: 1, updatedAt: "2026-12-21T00:00:00Z", plugins: [entry]})
        routes[`${CommunityAPI.SiteRoot}/odplugs/${entry.uuid}.odplug`] = archive
        vi.stubGlobal("fetch", async (input: string, init?: RequestInit): Promise<Response> => {
            const url = input.split("?")[0]
            inits.set(url, init)
            const body = routes[url]
            return body === undefined ? new Response("missing", {status: 404}) : new Response(body, {status: 200})
        })
    })
    afterAll(() => vi.unstubAllGlobals())
    it("lists them, asked without credentials", async () => {
        const index = await CommunityAPI.get().odplugs()
        expect(index.plugins).toEqual([entry])
        expect(inits.get(CommunityAPI.SiteOdplugsIndexFile)?.credentials).toBe("omit")
    })
    it("loads a listed version, its bytes checked against its id", async () => {
        expect(new TextDecoder().decode(await CommunityAPI.get().loadOdplug(entry))).toBe("an odplug")
        routes[`${CommunityAPI.SiteRoot}/odplugs/${entry.uuid}.odplug`] = new TextEncoder().encode("something else").buffer
        await expect(CommunityAPI.get().loadOdplug(entry)).rejects.toThrow("arrived damaged")
    })
})
