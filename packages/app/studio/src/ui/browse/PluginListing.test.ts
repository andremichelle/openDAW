import {beforeEach, describe, expect, it, vi} from "vitest"
import {Option} from "@opendaw/lib-std"

vi.hoisted(() => {if (Reflect.get(globalThis, "AudioWorkletNode") === undefined) {Reflect.set(globalThis, "AudioWorkletNode", class {})}})

import {PluginCatalogue} from "@opendaw/studio-adapters"
import {PluginStorage, WclapStorage} from "@opendaw/studio-core"
import {CommunityAPI} from "@/opendaw-api/CommunityAPI"
import {OdplugIndexEntry} from "@/opendaw-api/OdplugIndex"
import {WclapCatalog} from "@/opendaw-api/WclapCatalog"
import {WclapIndex, WclapIndexEntry} from "@/opendaw-api/WclapIndex"
import {OdplugUpdates} from "@/service/OdplugUpdates"
import {WclapUpdates} from "@/service/WclapUpdates"
import {WclapDescriber} from "@/service/WclapDescriber"
import {AssetLocation} from "./AssetLocation"
import {PluginListing} from "./PluginListing"

const [Older, Newer, Mine] = [1, 2, 3].map(digit => `${digit}`.repeat(8) + "-1111-4111-8111-111111111111")

const odplug = (id: string, name: string, version: string): OdplugIndexEntry => ({
    uuid: Newer, id, name, version, kind: "instrument", vendor: "acme", size: 10, url: "https://a", description: "", license: "MIT",
    supersedes: [], changes: "", compatible: null, measured: []
})
const info = (clapId: string, name: string) => ({clapId, name, vendor: "Vend", description: "", features: ["audio-effect"]})
const wclap: WclapIndexEntry = {
    uuid: Newer, name: "Chorus", size: 20, url: "", credits: "https://c", description: "wide", license: "GPL-3.0", plugins: [info("a.chorus", "Chorus")],
    supersedes: [Older], changes: "", compatible: null, measured: [], hidden: false
}
const indexOf = (...wclaps: ReadonlyArray<WclapIndexEntry>): WclapIndex => ({version: 1, folders: wclaps.length === 0 ? [] : [{name: "F", wclaps}]})

describe("PluginListing", () => {
    const stored = (...ids: ReadonlyArray<string>) => vi.spyOn(WclapStorage, "list").mockResolvedValue(ids)
    beforeEach(() => {
        vi.restoreAllMocks()
        stored()
        vi.spyOn(WclapStorage, "tombstones").mockResolvedValue({})
        vi.spyOn(OdplugUpdates, "find").mockResolvedValue([])
        vi.spyOn(PluginCatalogue, "added", "get").mockReturnValue([])
        vi.spyOn(PluginStorage, "storedAt").mockResolvedValue(new Map())
        vi.spyOn(CommunityAPI.get(), "odplugs").mockResolvedValue({version: 1, plugins: [odplug("acme.synth", "Synth", "1.1.0")]})
        vi.spyOn(WclapCatalog.get(), "trees").mockResolvedValue({cloud: indexOf(), community: indexOf(wclap)})
        vi.spyOn(WclapCatalog.get(), "all").mockResolvedValue([wclap])
        vi.spyOn(WclapDescriber, "describe").mockImplementation(async () => [info("x.y", "Mine")])
        vi.spyOn(WclapStorage, "loadId").mockResolvedValue(new ArrayBuffer(7))
    })
    const states = async (location: AssetLocation) => (await PluginListing.load(location)).map(({name, format, state}) => [name, format, state])

    it("lists both formats of the Community by name", async () => {
        expect(await states(AssetLocation.Community)).toEqual([["Chorus", "WebCLAP", "available"], ["Synth", "odPlug", "available"]])
    })
    it("adds what openDAW hosts, but neither a hidden plugin nor one the Community has too", async () => {
        const hosted: WclapIndexEntry = {...wclap, uuid: Mine, name: "Stretch", plugins: [info("a.stretch", "Stretch")], supersedes: []}
        const hidden: WclapIndexEntry = {...wclap, uuid: Older, name: "Gone", plugins: [info("a.gone", "Gone")], supersedes: [], hidden: true}
        vi.spyOn(WclapCatalog.get(), "trees").mockResolvedValue({cloud: indexOf(hosted, hidden, wclap), community: indexOf(wclap)})
        expect((await states(AssetLocation.Community)).map(([name]) => name)).toEqual(["Chorus", "Stretch", "Synth"])
    })
    it("tells installed and outdated apart, for both", async () => {
        stored(Older)
        vi.spyOn(PluginCatalogue, "added", "get").mockReturnValue([{id: "acme.synth", version: "1.0.0", icon: "Flask"}] as never)
        const outdated = [{entry: odplug("acme.synth", "Synth", "1.1.0"), installed: Option.wrap("1.0.0")}]
        vi.spyOn(OdplugUpdates, "find").mockResolvedValue(outdated)
        expect(await states(AssetLocation.Community)).toEqual([["Chorus", "WebCLAP", "outdated"], ["Synth", "odPlug", "outdated"]])
        stored(Older, Newer)
        vi.spyOn(OdplugUpdates, "find").mockResolvedValue([])
        expect(await states(AssetLocation.Community)).toEqual([["Chorus", "WebCLAP", "installed"], ["Synth", "odPlug", "installed"]])
    })
    it("lists what this device has, without the older build once the newer one is here", async () => {
        stored(Older, Newer, Mine)
        const ids = (await PluginListing.load(AssetLocation.Local)).map(({source}) => source.type === "stored-wclap" ? source.id : "")
        expect(ids.toSorted()).toEqual([Newer, Mine])
    })
    it("fails as a whole when the Community does not answer, but not for this device", async () => {
        vi.spyOn(CommunityAPI.get(), "odplugs").mockRejectedValue(new Error("offline"))
        await expect(PluginListing.load(AssetLocation.Community)).rejects.toThrow("offline")
        stored(Mine)
        expect(await PluginListing.load(AssetLocation.Local)).toHaveLength(1)
    })
    it("searches names, vendors and formats", async () => {
        const entries = await PluginListing.load(AssetLocation.Community)
        expect(PluginListing.search(entries, "webclap").map(({name}) => name)).toEqual(["Chorus"])
        expect(PluginListing.search(entries, "ACME").map(({name}) => name)).toEqual(["Synth"])
        expect(PluginListing.search(entries, "")).toHaveLength(2)
    })
    it("offers an update of a WebCLAP until its newer build is here", async () => {
        stored(Older)
        expect((await WclapUpdates.find()).map(({id, successor}) => [id, successor.uuid])).toEqual([[Older, Newer]])
        stored(Older, Newer)
        expect(await WclapUpdates.find()).toEqual([])
    })

    it("neither lists nor offers a removed WebCLAP whose older build stayed for a project", async () => {
        stored(Older, Mine)
        vi.spyOn(WclapStorage, "tombstones").mockResolvedValue({[Newer]: 1})
        expect(await WclapUpdates.find()).toEqual([])
        const local = await PluginListing.load(AssetLocation.Local)
        expect(local.map(({source}) => source.type === "stored-wclap" ? source.id : "")).toEqual([Mine])
        expect((await PluginListing.load(AssetLocation.Community)).find(({format}) => format === "WebCLAP")?.state).toBe("available")
    })

    it("offers no newer build of a plugin the catalogue hides", async () => {
        vi.spyOn(WclapStorage, "list").mockResolvedValue([Older])
        vi.spyOn(WclapCatalog.get(), "all").mockResolvedValue([{...wclap, hidden: true}])
        expect(await WclapUpdates.find()).toEqual([])
    })
})
