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
    cover: null,
    size: 4321,
    created: 1,
    modified: 2,
    samples: [],
    soundfonts: [],
    ...overrides
})

describe("CommunityTemplateIndex", () => {
    it("reads the community's index, every template CC0", () => {
        const [read] = CommunityTemplateIndex.parse({version: 1, templates: [entry()]})
        expect(read.name).toBe("Lo-fi Starter")
        expect(read.author.displayName).toBe("Ana")
        expect(read.licence).toBe("cc0")
    })
    it("skips an entry it does not understand, never the whole index", () => {
        const templates = CommunityTemplateIndex.parse({version: 1, templates: [entry({licence: "community"}), entry({name: "Kept"})]})
        expect(templates.map(({name}) => name)).toEqual(["Kept"])
    })
    it("refuses an index of another version", () => {
        expect(() => CommunityTemplateIndex.parse({version: 2, templates: []})).toThrow()
    })
})

describe("CommunityTemplateShare's check", () => {
    const kick = "0b4c3d4e-5f60-4172-8394-a5b6c7d8e9f0"
    const font = "2b4c3d4e-5f60-4172-8394-a5b6c7d8e9f0"

    it("reads the samples and soundfonts of a project file, and names an own sample for a template", async () => {
        const {CommunityPresetShare} = await import("./CommunityPresetShare")
        const graph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        graph.beginTransaction()
        AudioFileBox.create(graph, UUID.parse(kick), box => box.fileName.setValue("Kick 01"))
        SoundfontFileBox.create(graph, UUID.parse(font), box => box.fileName.setValue("Piano"))
        const project = ProjectSkeleton.encode(graph) as ArrayBuffer
        const assets = CommunityPresetShare.assetsOfGraph(ProjectSkeleton.graphChunk(project) as ArrayBuffer)
        expect(assets.map(({kind, name}) => `${kind}:${name}`).sort()).toEqual(["sample:Kick 01", "soundfont:Piano"])
        const missing = CommunityPresetShare.missing(assets, {samples: new Set(), soundfonts: new Set([font])})
        expect(CommunityPresetShare.refusal(missing, "template"))
            .toBe("Kick 01 is a sample of your own. Upload it as a community sample, then share the template again.")
    })
})
