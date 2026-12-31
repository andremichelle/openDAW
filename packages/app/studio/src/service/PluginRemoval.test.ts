import {beforeEach, describe, expect, it, vi} from "vitest"
import {Option, RuntimeNotifier} from "@opendaw/lib-std"

vi.hoisted(() => {
    if (Reflect.get(globalThis, "AudioWorkletNode") === undefined) {Reflect.set(globalThis, "AudioWorkletNode", class {})}
})

vi.mock("@opendaw/lib-dom", async importOriginal => {
    const original = await importOriginal<typeof import("@opendaw/lib-dom")>()
    return {...original, Html: {...original.Html, adoptStyleSheet: (_css: string, prefix?: string) => prefix ?? "C"}}
})

import {PluginStorage, StorageScan, WclapStorage} from "@opendaw/studio-core"
import {WclapCatalog} from "@/opendaw-api/WclapCatalog"
import type {StudioService} from "@/service/StudioService"
import {StorageInspector} from "@/storage/StorageInspector"
import {PluginRemoval} from "@/service/PluginRemoval"

const buildOf = (digit: number): string => `${String(digit).repeat(8)}-1111-4111-8111-111111111111`

describe("PluginRemoval", () => {
    const [newest, first, second, foreign] = [0, 1, 2, 3].map(buildOf)
    const owners: Record<string, string> = {[newest]: "acme.a", [first]: "acme.a", [second]: "acme.a", [foreign]: "acme.b"}
    const asset = (id: string, name: string, usedBy: ReadonlyArray<StorageScan.ItemRef>, installed = false): StorageScan.Asset =>
        ({kind: "odplug", id, name, size: 1000, path: id, origin: null, clapIds: [], usedBy, storedAt: 0, installed})
    const song: StorageScan.ItemRef = {kind: "project", id: "song"}
    const copy: StorageScan.ItemRef = {kind: "before-update", id: "copy"}
    const reportOf = (assets: ReadonlyArray<StorageScan.Asset>, failures: ReadonlyArray<string> = []): StorageScan.Report => ({
        total: 0, bookkeeping: 0, other: [], failures, assets,
        items: [{...song, name: "Song", size: 1, path: "", uses: [], notStored: []}, {...copy, name: "Kept Song", size: 1, path: "", uses: [], notStored: []}]
    })
    const service = {projectProfileService: {getValue: () => Option.None}} as unknown as StudioService
    const removed: Array<string> = []
    const messages: Array<string> = []
    const answer = {approved: true}
    const remove = (report: StorageScan.Report) => {
        vi.spyOn(StorageInspector, "scan").mockResolvedValue(report)
        return PluginRemoval.run(service, {format: "odPlug", id: "acme.a", name: "A"})
    }
    beforeEach(() => {
        vi.restoreAllMocks()
        removed.length = 0
        messages.length = 0
        answer.approved = true
        vi.spyOn(RuntimeNotifier, "progress").mockReturnValue({message: "", cancelled: false, terminate: () => {}} as unknown as ReturnType<typeof RuntimeNotifier.progress>)
        vi.spyOn(RuntimeNotifier, "approve").mockImplementation(async ({message}) => {messages.push(message); return answer.approved})
        vi.spyOn(PluginStorage, "contentIdOf").mockImplementation(async () => newest as Awaited<ReturnType<typeof PluginStorage.contentIdOf>>)
        vi.spyOn(PluginStorage, "versionOfBuild").mockImplementation(async build => Option.wrap({id: owners[build], build}))
        vi.spyOn(PluginStorage, "remove").mockImplementation(async id => {removed.push(id)})
        vi.spyOn(PluginStorage, "removeVersion").mockImplementation(async build => {removed.push(build)})
    })

    it("deletes the older versions nothing uses with it, and never another plugin's", async () => {
        expect(await remove(reportOf([asset(newest, "A 1.2", [], true), asset(first, "A 1.0", []), asset(second, "A 1.1", []), asset(foreign, "B 1.0", [])]))).toBe(true)
        expect(removed).toEqual([first, second, "acme.a"])
        expect(messages[0]).toContain("Older versions that nothing uses are deleted too: A 1.0, A 1.1 (")
        expect(messages[0]).not.toContain("B 1.0")
    })

    it("says that a project it could not read may need the plugin", async () => {
        await remove(reportOf([asset(newest, "A 1.2", [], true)], ["projects/v1/song/project.od"]))
        expect(messages[0]).toContain("Some projects or presets could not be read. They may need 'A' too.")
        await remove(reportOf([asset(newest, "A 1.2", [], true)]))
        expect(messages[1]).not.toContain("could not be read")
    })

    it("keeps an older version a project or a kept copy uses, and says so", async () => {
        await remove(reportOf([asset(newest, "A 1.2", [], true), asset(first, "A 1.0", [song]), asset(second, "A 1.1", [copy])]))
        expect(removed).toEqual(["acme.a"])
        expect(messages[0]).toContain("Older versions that are still used stay on this device: A 1.0, A 1.1, used by Song, Kept Song (before update).")
    })

    it("keeps every older version when a file could not be read", async () => {
        await remove(reportOf([asset(newest, "A 1.2", [], true), asset(first, "A 1.0", [])], ["projects/v1/x/project.od"]))
        expect(removed).toEqual(["acme.a"])
        expect(messages[0]).toContain("Older versions stay, some files could not be checked for them: A 1.0")
    })

    it("deletes the older files of a WebCLAP that nothing uses, else they would take its place in the list", async () => {
        const wclap = (id: string, usedBy: ReadonlyArray<StorageScan.ItemRef>): StorageScan.Asset => ({...asset(id, "a.chorus", usedBy), kind: "wclap"})
        const entry = {uuid: newest, supersedes: [first, second]}
        vi.spyOn(WclapCatalog.get(), "all").mockResolvedValue([entry] as unknown as Awaited<ReturnType<WclapCatalog["all"]>>)
        vi.spyOn(WclapStorage, "remove").mockImplementation(async id => {removed.push(id)})
        vi.spyOn(StorageInspector, "scan").mockResolvedValue(reportOf([wclap(newest, []), wclap(first, []), wclap(second, [song]), wclap(foreign, [])]))
        expect(await PluginRemoval.run(service, {format: "WebCLAP", id: newest, name: "Chorus"})).toBe(true)
        expect(removed).toEqual([first, newest])
        expect(messages[0]).toContain("Older versions that nothing uses are deleted too: 1 file (")
        expect(messages[0]).toContain("Older versions that are still used stay on this device: 1 file, used by Song.")
    })

    it("finds the older files when a newer build than the installed one is published", async () => {
        const wclap = (id: string): StorageScan.Asset => ({...asset(id, "a.chorus", []), kind: "wclap"})
        const entry = {uuid: foreign, supersedes: [first, second, newest]}
        vi.spyOn(WclapCatalog.get(), "all").mockResolvedValue([entry] as unknown as Awaited<ReturnType<WclapCatalog["all"]>>)
        vi.spyOn(WclapStorage, "remove").mockImplementation(async id => {removed.push(id)})
        vi.spyOn(StorageInspector, "scan").mockResolvedValue(reportOf([wclap(first), wclap(second), wclap(newest)]))
        expect(await PluginRemoval.run(service, {format: "WebCLAP", id: second, name: "Chorus"})).toBe(true)
        expect(removed).toEqual([first, second])
    })

    it("deletes nothing when cancelled, and says nothing about versions there are none of", async () => {
        answer.approved = false
        expect(await remove(reportOf([asset(newest, "A 1.2", [], true)]))).toBe(false)
        expect(removed).toEqual([])
        expect(messages[0]).toBe("Delete 'A' from this device and from your cloud backup?")
    })
})
