// @vitest-environment node
// An update whose fields differ from the loaded version is kept for the next start, the session keeps the old one.
import {beforeEach, describe, expect, it, vi} from "vitest"
import {UUID} from "@opendaw/lib-std"

const files = vi.hoisted(() => new Map<string, Uint8Array>())
const failing = vi.hoisted(() => ({write: false, read: false}))

vi.mock("../Workers", () => ({
    Workers: {
        Opfs: {
            exists: async (path: string) => files.has(path) || Array.from(files.keys()).some(key => key.startsWith(`${path}/`)),
            read: async (path: string) => {
                const bytes = files.get(path)
                if (failing.read && path.endsWith(".odplug")) {throw new Error(`Unreadable ${path}`)}
                if (bytes === undefined) {throw new Error(`NotFound ${path}`)}
                return bytes
            },
            write: async (path: string, bytes: Uint8Array) => {
                if (failing.write) {throw new Error("QuotaExceeded")}
                files.set(path, bytes.slice())
            },
            delete: async (path: string) => {files.delete(path)},
            list: async (folder: string) => Array.from(files.keys())
                .filter(path => path.startsWith(`${folder}/`))
                .map(path => ({name: path.substring(folder.length + 1), kind: "file"}))
        }
    }
}))

import {PluginPackages} from "./PluginPackages"
import {PluginStorage} from "./PluginStorage"
import {effectPlugin} from "./PluginArchives.test-helper"

const Width = {10: {type: "float32", name: "width", value: 0.5, constraints: "unipolar", unit: "%"}}
const versionOf = (id: string) => PluginPackages.byId(id).unwrap(id).manifest.version
const keptVersionOf = async (id: string) => (await PluginPackages.manifestOf(await PluginStorage.read(id))).version

describe("PluginStorage.install", () => {
    beforeEach(() => files.clear())

    it("replaces the loaded version at once when the fields are the same", async () => {
        await PluginStorage.install(effectPlugin("acme.same", "1.0.0"))
        expect((await PluginStorage.install(effectPlugin("acme.same", "1.0.1"))).type).toBe("installed")
        expect(versionOf("acme.same")).toBe("1.0.1")
        expect(await keptVersionOf("acme.same")).toBe("1.0.1")
    })

    it("keeps a version with other fields for the next start and leaves the loaded one", async () => {
        await PluginStorage.install(effectPlugin("acme.other", "1.0.0"), 1)
        const loaded = PluginPackages.byId("acme.other").unwrap("loaded")
        const installation = await PluginStorage.install(effectPlugin("acme.other", "1.0.2", Width), 2)
        expect(installation).toMatchObject({type: "next-start", manifest: {id: "acme.other", version: "1.0.2"}})
        expect(PluginPackages.byId("acme.other").unwrap("still")).toBe(loaded)
        expect(await keptVersionOf("acme.other")).toBe("1.0.2")
        expect((await PluginStorage.storedAt()).get("acme.other")).toBe(2)
    })

    it("names the kept file by its content", async () => {
        const [first, second] = [effectPlugin("acme.content", "1.0.0"), effectPlugin("acme.content", "1.0.0", Width)]
        const idOf = async (archive: ArrayBuffer) => UUID.toString(await UUID.sha256(archive))
        await PluginStorage.install(first)
        expect(await PluginStorage.contentIdOf("acme.content")).toBe(await idOf(first))
        await PluginStorage.install(second)
        expect(await PluginStorage.contentIdOf("acme.content")).toBe(await idOf(second))
        await PluginStorage.remove("acme.content")
        await expect(PluginStorage.contentIdOf("acme.content")).rejects.toThrow()
    })

    it("removes a loaded plugin whose file cannot be read", async () => {
        await PluginStorage.install(effectPlugin("acme.broken", "1.0.0"))
        failing.read = true
        await PluginStorage.remove("acme.broken").finally(() => failing.read = false)
        expect(await PluginStorage.list()).toEqual([])
        expect(Object.keys(await PluginStorage.tombstones())).toContain("acme.broken")
    })

    it("hands out the loaded version to projects and rooms until the next start", async () => {
        const loadedVersionOf = async (id: string) => (await PluginPackages.manifestOf(await PluginStorage.readLoaded(id))).version
        await PluginStorage.install(effectPlugin("acme.travel", "1.0.0"))
        expect(await loadedVersionOf("acme.travel")).toBe("1.0.0")
        await PluginStorage.install(effectPlugin("acme.travel", "1.0.2", Width))
        await PluginStorage.keep("acme.travel", effectPlugin("acme.travel", "1.0.3", Width))
        expect([await loadedVersionOf("acme.travel"), await keptVersionOf("acme.travel")]).toEqual(["1.0.0", "1.0.3"])
        await PluginStorage.install(effectPlugin("acme.travel", "1.0.4"))
        expect([await loadedVersionOf("acme.travel"), await keptVersionOf("acme.travel")]).toEqual(["1.0.4", "1.0.4"])
        await PluginStorage.discard("acme.travel")
        expect(await loadedVersionOf("acme.travel")).toBe("1.0.4")
        expect(await PluginStorage.readableIds()).toContain("acme.travel")
        expect((await PluginStorage.storedAt()).has("acme.travel")).toBe(false)
        await PluginStorage.install(effectPlugin("acme.travel", "1.0.5", Width))
        expect([await loadedVersionOf("acme.travel"), await keptVersionOf("acme.travel")]).toEqual(["1.0.4", "1.0.5"])
        failing.write = true
        await expect(PluginStorage.install(effectPlugin("acme.travel", "1.0.6"))).rejects.toThrow("could not be kept")
        failing.write = false
        expect([await loadedVersionOf("acme.travel"), await keptVersionOf("acme.travel")]).toEqual(["1.0.6", "1.0.5"])
    })

    it("keeps the old file when the new version is broken", async () => {
        await PluginStorage.install(effectPlugin("acme.broken", "1.0.0"))
        await expect(PluginStorage.install(effectPlugin("acme.broken", "1.0.2", {10: {type: "nonsense", name: "width"}}))).rejects.toThrow()
        expect(await keptVersionOf("acme.broken")).toBe("1.0.0")
    })

    it("refuses other fields where nothing is kept", async () => {
        await PluginPackages.install(effectPlugin("acme.direct", "1.0.0"))
        await expect(PluginPackages.install(effectPlugin("acme.direct", "1.0.2", Width))).rejects.toThrow(/loaded with other fields, reload openDAW/)
    })
})
