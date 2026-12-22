// @vitest-environment node
// An update whose fields differ from the loaded version is kept for the next start, the session keeps the old one.
import {beforeEach, describe, expect, it, vi} from "vitest"

const files = vi.hoisted(() => new Map<string, Uint8Array>())

vi.mock("../Workers", () => ({
    Workers: {
        Opfs: {
            exists: async (path: string) => files.has(path) || Array.from(files.keys()).some(key => key.startsWith(`${path}/`)),
            read: async (path: string) => {
                const bytes = files.get(path)
                if (bytes === undefined) {throw new Error(`NotFound ${path}`)}
                return bytes
            },
            write: async (path: string, bytes: Uint8Array) => {files.set(path, bytes.slice())},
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
