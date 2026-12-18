// @vitest-environment node
// a new version of an installed plugin: the same box schemas install at once, other ones are kept for the next start
import {beforeEach, describe, expect, it, vi} from "vitest"

const files = vi.hoisted(() => new Map<string, Uint8Array>())

vi.mock("../Workers", () => ({
    Workers: {
        Opfs: {
            exists: async (path: string) => files.has(path) || Array.from(files.keys()).some(key => key.startsWith(`${path}/`)),
            list: async (path: string) => Array.from(files.keys()).filter(key => key.startsWith(`${path}/`))
                .map(key => ({kind: "file", name: key.slice(path.length + 1)})),
            read: async (path: string) => {
                const bytes = files.get(path)
                if (bytes === undefined) {throw new Error(`NotFound ${path}`)}
                return bytes
            },
            write: async (path: string, bytes: Uint8Array) => {files.set(path, bytes.slice())},
            delete: async (path: string) => {files.delete(path)}
        }
    }
}))

import {PluginPackages} from "./PluginPackages"
import {PluginStorage} from "./PluginStorage"
import {effectPlugin} from "./PluginArchives.test-helper"

const keptVersion = async (id: string): Promise<string> =>
    (await PluginPackages.manifestOf(await PluginStorage.read(id))).version ?? ""

const loadedVersion = (id: string): string => PluginPackages.byId(id).unwrap(id).manifest.version ?? ""

describe("PluginStorage.update", () => {
    beforeEach(() => files.clear())

    it("installs a plugin that is not loaded yet", async () => {
        const update = await PluginStorage.update(effectPlugin("acme.update.new", "1.0.0"))
        expect(update.kind).toBe("installed")
        expect(loadedVersion("acme.update.new")).toBe("1.0.0")
        expect(await keptVersion("acme.update.new")).toBe("1.0.0")
    })

    it("replaces a loaded version at once when its box schemas are the same", async () => {
        await PluginStorage.install(effectPlugin("acme.update.same", "1.0.0"))
        const update = await PluginStorage.update(effectPlugin("acme.update.same", "1.0.1"))
        expect(update.kind).toBe("installed")
        expect(loadedVersion("acme.update.same")).toBe("1.0.1")
        expect(await keptVersion("acme.update.same")).toBe("1.0.1")
    })

    it("keeps a version with other box schemas for the next start and leaves the loaded one running", async () => {
        await PluginStorage.install(effectPlugin("acme.update.other", "1.0.0", "Rosin"))
        const update = await PluginStorage.update(effectPlugin("acme.update.other", "1.0.2", "Noise"))
        expect(update.kind).toBe("on-reload")
        expect(update.kind === "on-reload" && update.manifest.version).toBe("1.0.2")
        expect(loadedVersion("acme.update.other")).toBe("1.0.0")
        expect(await keptVersion("acme.update.other")).toBe("1.0.2")
        await expect(PluginStorage.install(effectPlugin("acme.update.other", "1.0.2", "Noise"))).rejects.toThrow(/reload openDAW/)
    })

    it("keeps nothing of an archive that is not a valid plugin", async () => {
        await PluginStorage.install(effectPlugin("acme.update.valid", "1.0.0"))
        await expect(PluginStorage.update(effectPlugin("../acme.update.valid", "1.0.2", "Noise"))).rejects.toThrow()
        expect(await keptVersion("acme.update.valid")).toBe("1.0.0")
    })
})
