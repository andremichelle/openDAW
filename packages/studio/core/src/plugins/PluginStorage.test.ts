// @vitest-environment node
// An update becomes the newest version, the version it replaces stays for the projects that use it.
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

const buildOf = PluginPackages.buildOf
const readVersion = async (id: string, build: UUID.String) =>
    (await PluginPackages.manifestOf(await PluginStorage.readVersion({id, build}))).version

describe("PluginStorage.install", () => {
    beforeEach(() => files.clear())

    it("makes the new version the one of new devices and keeps the old one for its projects", async () => {
        const [first, second] = [effectPlugin("acme.other", "1.0.0"), effectPlugin("acme.other", "1.0.2", Width)]
        await PluginStorage.install(first, 1)
        await PluginStorage.install(second, 2)
        expect(versionOf("acme.other")).toBe("1.0.2")
        expect(await keptVersionOf("acme.other")).toBe("1.0.2")
        expect((await PluginStorage.storedAt()).get("acme.other")).toBe(2)
        expect(await readVersion("acme.other", await buildOf(first))).toBe("1.0.0")
        expect(PluginPackages.byId(`acme.other:${await buildOf(first)}`).unwrap("old").manifest.version).toBe("1.0.0")
        expect(Array.from((await PluginStorage.buildsStoredAt()).keys())).toEqual([await buildOf(first)])
    })

    it("holds a version once when it becomes the newest again", async () => {
        const [first, second] = [effectPlugin("acme.back", "1.0.0"), effectPlugin("acme.back", "2.0.0")]
        await PluginStorage.install(first)
        await PluginStorage.install(second)
        await PluginStorage.install(first)
        expect(versionOf("acme.back")).toBe("1.0.0")
        expect(Array.from((await PluginStorage.buildsStoredAt()).keys())).toEqual([await buildOf(second)])
    })

    it("installs a version for a project beside the newest", async () => {
        const [older, newest] = [effectPlugin("acme.beside", "1.0.0"), effectPlugin("acme.beside", "2.0.0")]
        await PluginStorage.install(newest)
        await PluginStorage.installBuild(older)
        expect(versionOf("acme.beside")).toBe("2.0.0")
        expect(await readVersion("acme.beside", await buildOf(older))).toBe("1.0.0")
        await PluginStorage.installBuild(newest)
        expect((await PluginStorage.buildsStoredAt()).size).toBe(1)
    })

    it("makes a project's version the newest when the plugin is not installed", async () => {
        await PluginStorage.installBuild(effectPlugin("acme.first.project", "1.0.0"))
        expect((await PluginStorage.storedAt()).has("acme.first.project")).toBe(true)
        expect((await PluginStorage.buildsStoredAt()).size).toBe(0)
    })

    it("records which version the names without a build stand for, a later version does not take it over", async () => {
        const first = effectPlugin("acme.recorded", "1.0.0")
        await PluginStorage.install(first)
        await PluginStorage.install(effectPlugin("acme.recorded", "2.0.0"))
        const recorded = JSON.parse(new TextDecoder().decode(files.get(PluginStorage.BindingsPath)))
        expect(recorded["acme.recorded"]).toBe(await buildOf(first))
        expect(PluginPackages.byBoxType("acme.recorded:DeviceBox").unwrap("bound").manifest.version).toBe("1.0.0")
    })

    it("records the installed versions at the first start and reads an earlier record", async () => {
        const [recorded, later] = [effectPlugin("acme.start", "1.0.0"), effectPlugin("acme.start", "2.0.0")]
        files.set(PluginStorage.BindingsPath, new TextEncoder().encode(JSON.stringify({"acme.start": await buildOf(recorded)})))
        files.set(`${PluginStorage.Folder}/acme.start${PluginStorage.Extension}`, new Uint8Array(later))
        files.set(`${PluginStorage.Folder}/acme.start.new${PluginStorage.Extension}`, new Uint8Array(effectPlugin("acme.start.new")))
        expect(await PluginStorage.restore()).toEqual([])
        const written = JSON.parse(new TextDecoder().decode(files.get(PluginStorage.BindingsPath)))
        expect(written["acme.start"]).toBe(await buildOf(recorded))
        expect(written["acme.start.new"]).toBe(await buildOf(effectPlugin("acme.start.new")))
    })

    it("names the kept file by its content", async () => {
        const [first, second] = [effectPlugin("acme.content", "1.0.0"), effectPlugin("acme.content", "1.0.0", Width)]
        await PluginStorage.install(first)
        expect(await PluginStorage.contentIdOf("acme.content")).toBe(await buildOf(first))
        await PluginStorage.install(second)
        expect(await PluginStorage.contentIdOf("acme.content")).toBe(await buildOf(second))
        await PluginStorage.remove("acme.content")
        await expect(PluginStorage.contentIdOf("acme.content")).rejects.toThrow()
    })

    it("hands out a removed plugin to the open project until the next start", async () => {
        const plugin = effectPlugin("acme.travel", "1.0.0")
        await PluginStorage.install(plugin)
        await PluginStorage.remove("acme.travel")
        expect(await PluginStorage.list()).toEqual([])
        expect(await readVersion("acme.travel", await buildOf(plugin))).toBe("1.0.0")
    })

    it("removes a plugin whose file cannot be read", async () => {
        await PluginStorage.install(effectPlugin("acme.broken", "1.0.0"))
        failing.read = true
        await PluginStorage.remove("acme.broken").finally(() => failing.read = false)
        expect(await PluginStorage.list()).toEqual([])
        expect(Object.keys(await PluginStorage.tombstones())).toContain("acme.broken")
    })

    it("says that a version could not be kept, the session runs it and hands it out", async () => {
        const plugin = effectPlugin("acme.full", "1.0.0")
        failing.write = true
        await expect(PluginStorage.install(plugin).finally(() => failing.write = false)).rejects.toThrow("could not be kept")
        expect(versionOf("acme.full")).toBe("1.0.0")
        expect(await readVersion("acme.full", await buildOf(plugin))).toBe("1.0.0")
    })

    it("keeps the old file when the new version is broken", async () => {
        await PluginStorage.install(effectPlugin("acme.sound", "1.0.0"))
        await expect(PluginStorage.install(effectPlugin("acme.sound", "1.0.2", {10: {type: "nonsense", name: "width"}}))).rejects.toThrow()
        expect(await keptVersionOf("acme.sound")).toBe("1.0.0")
        expect(versionOf("acme.sound")).toBe("1.0.0")
    })

    it("refuses a file from the backup under another build", async () => {
        const wrong = UUID.toString(UUID.generate())
        await expect(PluginStorage.receiveBuild(wrong, effectPlugin("acme.wrong"), 1)).rejects.toThrow(/content address/)
    })
})
