import {afterEach, beforeEach, describe, expect, it, vi} from "vitest"
import {UUID} from "@opendaw/lib-std"
import {SoundfontMetaData} from "@opendaw/studio-adapters"
import {ExternalLib} from "../ExternalLib"
import {SoundfontStorage} from "./SoundfontStorage"
import {GlobalSoundfontLoaderManager} from "./GlobalSoundfontLoaderManager"
import {SoundfontLoading} from "./SoundfontLoading"

// A soundfont loaded into a Sampler while a Soundfont device already had it loaded: the "Loading Soundfont"
// dialog waited forever (the wait threw before it could close the dialog). A loader that failed waited forever too.
const meta: SoundfontMetaData = {name: "Piano", size: 4, url: "", license: "", origin: "openDAW"}
type FakeBank = { readonly bytes: Uint8Array }

describe("SoundfontLoading.bank", () => {
    const reader = {fail: false}
    beforeEach(() => {
        reader.fail = false
        vi.spyOn(console, "warn").mockImplementation(() => {})
        vi.spyOn(ExternalLib, "Soundfont").mockImplementation(async () => (reader.fail
            ? {status: "rejected", error: new Error("reader not loaded")}
            : {status: "resolved", value: (bytes: ArrayBuffer) => ({bytes: new Uint8Array(bytes)})}
        ) as unknown as Awaited<ReturnType<typeof ExternalLib.Soundfont>>)
        vi.spyOn(SoundfontStorage, "get").mockReturnValue({
            load: async () => {throw new DOMException("not stored", "NotFoundError")},
            save: async () => {}
        } as unknown as SoundfontStorage)
    })
    afterEach(() => vi.restoreAllMocks())

    const manager = (fetch: () => Promise<[ArrayBuffer, SoundfontMetaData]>) => new GlobalSoundfontLoaderManager({fetch})

    it("resolves a loader that is loading, with its progress", async () => {
        const loader = manager(async () => [new Uint8Array([1, 2]).buffer, meta]).getOrCreate(UUID.generate())
        const bank = await SoundfontLoading.bank(loader, () => {})
        expect(Array.from((bank as unknown as FakeBank).bytes)).toEqual([1, 2])
    })

    it("resolves at once a loader that is already loaded", async () => {
        const loader = manager(async () => [new Uint8Array([3]).buffer, meta]).getOrCreate(UUID.generate())
        await SoundfontLoading.bank(loader, () => {})
        expect(loader.state.type).toBe("loaded")
        const bank = await SoundfontLoading.bank(loader, () => {})
        expect(Array.from((bank as unknown as FakeBank).bytes)).toEqual([3])
    })

    it("loads again a loader that failed before", async () => {
        const attempts = {count: 0}
        const loader = manager(async () => {
            if (attempts.count++ === 0) {throw new TypeError("Failed to fetch")}
            return [new Uint8Array([4]).buffer, meta]
        }).getOrCreate(UUID.generate())
        await expect(SoundfontLoading.bank(loader, () => {})).rejects.toThrow("Failed to fetch")
        expect(loader.state.type).toBe("error")
        const bank = await SoundfontLoading.bank(loader, () => {})
        expect(Array.from((bank as unknown as FakeBank).bytes)).toEqual([4])
    })

    it("rejects when the soundfont reader cannot be loaded", async () => {
        reader.fail = true
        const loader = manager(async () => [new Uint8Array(1).buffer, meta]).getOrCreate(UUID.generate())
        await expect(SoundfontLoading.bank(loader, () => {})).rejects.toThrow("reader not loaded")
    })
})
