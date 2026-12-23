import {afterEach, describe, expect, it, vi} from "vitest"
import {Errors, Option} from "@opendaw/lib-std"
import type {Project} from "@opendaw/studio-core"

const community = vi.hoisted(() => ({rendered: () => {}, uploaded: () => {}, converted: 0, finished: 0}))
vi.mock("@/community/PublishCommunity", () => ({PublishCommunity: {
    uploadFiles: async () => {
        community.uploaded()
        return "upload"
    },
    finish: async () => {
        community.finished++
        return {url: "https://community.test/drafts/1"}
    }
}}))
vi.mock("@/tutorial/TutorialState", () => ({TutorialState: {missingIn: () => Option.None}}))
vi.mock("@/tutorial/TutorialFile", () => ({TutorialFile: {}}))
vi.mock("@/tutorial/TutorialDuration", () => ({TutorialDuration: {minutesOf: () => 5}}))
vi.mock("@opendaw/lib-dsp", async original => ({...await original<object>(), WavFile: {encodeInts24: () => new ArrayBuffer(4)}}))
vi.mock("@opendaw/studio-core/FFmpegWorker", () => ({FFmpegWorker: {
    load: async () => ({flacConverter: () => ({convert: async () => {
        community.converted++
        return new ArrayBuffer(4)
    }})})
}}))
vi.mock("@opendaw/studio-core", () => ({
    MixdownSection: {collect: () => [{type: "loop", passes: 2}]},
    OfflineEngineRenderer: {renderSection: async () => {
        community.rendered()
        return {}
    }}
}))

describe("CommunityTutorialShare", () => {
    const share = async (abortSignal: AbortSignal) => {
        const {CommunityTutorialShare} = await import("./CommunityTutorialShare")
        const tutorial = {name: "Test", chapters: [], closing: "Done"}
        return CommunityTutorialShare.share({tutorial, description: "Test"}, {copy: () => ({})} as unknown as Project,
            {apiBase: "https://community.test", token: "test", name: "test"} as never, abortSignal)
    }

    afterEach(() => {
        community.finished = 0
        community.converted = 0
        community.rendered = () => {}
        community.uploaded = () => {}
    })

    it("answers with the address of the draft", async () => {
        expect(await share(new AbortController().signal)).toBe("https://community.test/drafts/1")
    })

    it("makes no draft when it is cancelled during the upload", async () => {
        const controller = new AbortController()
        community.uploaded = () => controller.abort()
        await expect(share(controller.signal)).rejects.toBe(Errors.AbortError)
        expect(community.finished).toBe(0)
    })

    it("does not convert a preview that was cancelled while it rendered", async () => {
        const controller = new AbortController()
        community.rendered = () => controller.abort()
        await expect(share(controller.signal)).rejects.toBe(Errors.AbortError)
        expect([community.converted, community.finished]).toEqual([0, 0])
    })
})
