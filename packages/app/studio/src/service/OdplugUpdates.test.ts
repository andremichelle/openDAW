import {beforeEach, describe, expect, it, vi} from "vitest"
import {UUID} from "@opendaw/lib-std"

vi.hoisted(() => {
    if (Reflect.get(globalThis, "AudioWorkletNode") === undefined) {Reflect.set(globalThis, "AudioWorkletNode", class {})}
})

import {PluginCatalogue} from "@opendaw/studio-adapters"
import {PluginStorage} from "@opendaw/studio-core"
import {CommunityAPI} from "@/opendaw-api/CommunityAPI"
import {OdplugIndexEntry} from "@/opendaw-api/OdplugIndex"
import {OdplugUpdates} from "./OdplugUpdates"

const Shared = "11111111-1111-4111-8111-111111111111"
const Other = "22222222-2222-4222-8222-222222222222"

const entry = (id: string, version: string): OdplugIndexEntry => ({
    uuid: Shared, id, name: id, version, kind: "instrument", vendor: "", size: 1, url: "", description: "", license: "", supersedes: [], changes: "", compatible: null, measured: []
})

describe("OdplugUpdates.find", () => {
    const labelsOf = async (installed: string, contentId: string, shared: string): Promise<ReadonlyArray<string>> => {
        vi.spyOn(PluginStorage, "storedAt").mockResolvedValue(new Map([["acme.synth", 1]]))
        vi.spyOn(PluginStorage, "contentIdOf").mockResolvedValue(UUID.asString(contentId))
        vi.spyOn(PluginCatalogue, "added", "get").mockReturnValue([{id: "acme.synth", version: installed}] as never)
        vi.spyOn(CommunityAPI.get(), "odplugs").mockResolvedValue({version: 1, plugins: [entry("acme.synth", shared), entry("acme.never", "1.0.0")]})
        return (await OdplugUpdates.find()).map(OdplugUpdates.labelOf)
    }
    beforeEach(() => {vi.restoreAllMocks()})

    it("offers nothing for the shared file itself, whatever version the session still runs", async () => {
        expect(await labelsOf("1.0.0", Shared, "1.0.0")).toEqual([])
        expect(await labelsOf("1.0.0", Shared, "1.1.0")).toEqual([])
    })
    it("offers a file that was replaced under the same version", async () =>
        expect(await labelsOf("1.0.0", Other, "1.0.0")).toEqual(["1.0.0, new file"]))
    it("offers a newer version", async () => expect(await labelsOf("1.9.0", Other, "1.10.0")).toEqual(["1.9.0 → 1.10.0"]))
    it("offers the final version to someone with its beta, not the other way round", async () => {
        expect(await labelsOf("1.0.0-beta", Other, "1.0.0")).toEqual(["1.0.0-beta → 1.0.0"])
        expect(await labelsOf("1.0.0", Other, "1.0.0-beta")).toEqual([])
    })
    it("leaves a build that is ahead of the shared one alone", async () => expect(await labelsOf("1.10.0", Other, "1.9.0")).toEqual([]))
})
