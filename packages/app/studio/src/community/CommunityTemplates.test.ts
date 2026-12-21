import {describe, expect, it, vi} from "vitest"
import {Option, UUID} from "@opendaw/lib-std"
import {BoxGraph} from "@opendaw/lib-box"
import {AudioFileBox, BoxIO, SoundfontFileBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton} from "@opendaw/studio-adapters"
import {CommunityTemplateIndex} from "./CommunityTemplateIndex"

vi.hoisted(() => {
    if (Reflect.get(globalThis, "AudioWorkletNode") === undefined) {Reflect.set(globalThis, "AudioWorkletNode", class {})}
})

vi.mock("@/opendaw-api", () => ({OpenSampleAPI: {}, OpenSoundfontAPI: {}}))
vi.mock("@/community/CommunitySampleAPI", () => ({CommunitySampleAPI: {}}))

// Templates on the openDAW Community (its plans/23-project-templates.md, founder 2026-12-11)
const entry = (overrides: Record<string, unknown> = {}) => ({
    uuid: "740a9318-9e11-4b34-b791-317fc5a30dab",
    name: "Lo-fi Starter",
    description: "Drums, keys and a bus.",
    tags: ["lofi"],
    licence: "cc0",
    author: {handle: "ana", displayName: "Ana"},
    page: "https://opendaw.community/@ana/templates/lo-fi-starter",
    file: "https://opendaw.community/api/publish/templates/file/abc.od",
    size: 4321,
    created: 1,
    modified: 2,
    samples: [],
    soundfonts: [],
    ...overrides
})

describe("CommunityTemplateIndex", () => {
    it("reads the community's index, each template under CC0 or the openDAW Community Licence", () => {
        const [read, community] = CommunityTemplateIndex.parse({version: 1, templates: [entry(), entry({licence: "community"})]})
        expect(read.name).toBe("Lo-fi Starter")
        expect(read.author.displayName).toBe("Ana")
        expect(read.licence).toBe("cc0")
        expect(community.licence).toBe("community")
    })
    it("skips an entry it does not understand, never the whole index", () => {
        const templates = CommunityTemplateIndex.parse({version: 1, templates: [entry({licence: "cc-by"}), entry({name: "Kept"})]})
        expect(templates.map(({name}) => name)).toEqual(["Kept"])
    })
    it("refuses an index of another version", () => {
        expect(() => CommunityTemplateIndex.parse({version: 2, templates: []})).toThrow()
    })
})
