// @vitest-environment jsdom

import {describe, expect, it, vi} from "vitest"
import type {StudioService} from "@/service/StudioService"
import {CommunityScriptIndex} from "@/community/CommunityScriptIndex"

// the studio's core extends it when it loads, jsdom has none
vi.stubGlobal("AudioWorkletNode", class {})
vi.mock("@opendaw/lib-dom", async importOriginal => {
    const original = await importOriginal<typeof import("@opendaw/lib-dom")>()
    return {...original, Html: {...original.Html, adoptStyleSheet: (_css: string, prefix?: string) => prefix ?? "C"}}
})
const {SpotlightCreateEntries} = await import("@/ui/spotlight/SpotlightCreateEntries")

const script = (kind: CommunityScriptIndex.Kind, name: string): CommunityScriptIndex.Entry => ({
    id: 1, kind, name, description: "", author: {handle: "ada", displayName: "Ada"}, page: "", profile: "",
    snapshot: null, code: "", likeCount: 0, published: 0, modified: 0
})

describe("Spotlight's scripts", () => {
    it("offers the device scripts members share on the openDAW Community, never a project script", () => {
        const service = {hasProfile: false, presets: {presets: () => []}} as unknown as StudioService
        const entries = SpotlightCreateEntries.collect(service,
            [script("apparat", "Tone"), script("werkstatt", "Crush"), script("spielwerk", "Arp"), script("project", "Song")], [])
        const scripts = entries.flatMap(entry => [entry, ...entry.children]).filter(entry => entry.detail === "Script by Ada")
        expect(new Set(scripts.map(({label}) => label))).toEqual(new Set([
            "Create Apparat with Tone script", "Create Werkstatt with Crush script", "Create Spielwerk with Arp script"
        ]))
    })
})
