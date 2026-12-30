// @vitest-environment node
// plans/done/project-plugins-travel.md phase 2: every installed .odplug is backed up and comes back on every device,
// a removal reaches every device, a newer install of the same id replaces the older file.
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest"
import {Errors, Progress, RuntimeNotification, RuntimeNotifier, UUID} from "@opendaw/lib-std"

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
                .map(path => path.substring(folder.length + 1).split("/"))
                .map(([name, ...rest]) => ({name, kind: rest.length === 0 ? "file" : "directory"}))
        }
    }
}))

import {BoxGraph} from "@opendaw/lib-box"
import {PluginBindings, PluginDevices, ProjectSkeleton} from "@opendaw/studio-adapters"
import {ProjectPaths} from "../project/ProjectPaths"
import {CloudHandler} from "./CloudHandler"
import {CloudBackupPlugins} from "./CloudBackupPlugins"
import {PluginStorage} from "../plugins/PluginStorage"
import {PluginPackages} from "../plugins/PluginPackages"
import {PluginUses} from "../plugins/PluginUses"
import {archive, bufferOf, effectPlugin, encodeJson} from "../plugins/PluginArchives.test-helper"

class FakeCloud implements CloudHandler {
    readonly store = new Map<string, ArrayBuffer>()
    readonly uploads: Array<string> = []
    async upload(path: string, data: ArrayBuffer): Promise<void> {
        this.uploads.push(path)
        this.store.set(path, data)
    }
    async exists(path: string): Promise<boolean> {return this.store.has(path)}
    async download(path: string): Promise<ArrayBuffer> {
        const data = this.store.get(path)
        if (data === undefined) {throw new Errors.FileNotFound(path)}
        return data
    }
    async list(): Promise<string[]> {return Array.from(this.store.keys())}
    async delete(path: string): Promise<void> {this.store.delete(path)}
    async alive(): Promise<void> {}
    catalog(): Record<string, number> {
        const data = this.store.get(CloudBackupPlugins.RemoteCatalogPath)
        return data === undefined ? {} : JSON.parse(new TextDecoder().decode(data))
    }
}

const notified: Array<string> = []

beforeAll(() => RuntimeNotifier.install({
    info: async () => {},
    approve: async () => true,
    progress: () => ({message: "", terminate: () => {}}) as RuntimeNotification.ProgressUpdater,
    notify: (request: RuntimeNotification.NotifyRequest) => {notified.push(request.message)}
}))

const projectWith = (boxType: string): BoxGraph => {
    const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
    boxGraph.beginTransaction()
    PluginDevices.createStockEffect(boxGraph, boxType, primaryAudioUnitBox.audioEffects, 0, "Needed", {})
    boxGraph.endTransaction()
    return boxGraph
}

const sync = (cloud: CloudHandler): Promise<void> => CloudBackupPlugins.start(cloud, Progress.Empty, () => {})
const keptFile = (id: string): string => `${PluginStorage.Folder}/${id}${PluginStorage.Extension}`

// another device: its own OPFS, this session's installed plugins stay (a fresh id stands for a plugin it never had)
const otherDevice = (): Map<string, Uint8Array> => {
    const saved = new Map(files)
    files.clear()
    return saved
}

describe("CloudBackupPlugins", () => {
    afterEach(() => {
        files.clear()
        notified.length = 0
    })

    it("uploads every kept plugin, used by a project or not", async () => {
        const cloud = new FakeCloud()
        await PluginStorage.install(effectPlugin("acme.backup.a"))
        await PluginStorage.install(effectPlugin("acme.backup.b"))
        await sync(cloud)
        expect(Object.keys(cloud.catalog()).sort()).toEqual(["acme.backup.a", "acme.backup.b"])
        expect(cloud.store.has(CloudBackupPlugins.pathFor("acme.backup.a"))).toBe(true)
        cloud.uploads.length = 0
        await sync(cloud)
        expect(cloud.uploads).toEqual([])
    })

    it("installs a plugin from the backup on a device that never had it, without asking", async () => {
        const cloud = new FakeCloud()
        cloud.store.set(CloudBackupPlugins.pathFor("acme.backup.down"), effectPlugin("acme.backup.down"))
        cloud.store.set(CloudBackupPlugins.RemoteCatalogPath, bufferOf(encodeJson({"acme.backup.down": 1000})))
        await sync(cloud)
        expect(PluginPackages.byId("acme.backup.down").nonEmpty()).toBe(true)
        expect(files.has(keptFile("acme.backup.down"))).toBe(true)
        expect((await PluginStorage.storedAt()).get("acme.backup.down")).toBe(1000)
    })

    it("removes a plugin on every device once it is removed on one", async () => {
        const cloud = new FakeCloud()
        await PluginStorage.install(effectPlugin("acme.backup.gone"))
        await sync(cloud)
        const deviceA = otherDevice()
        await sync(cloud)
        expect(files.has(keptFile("acme.backup.gone"))).toBe(true)
        const deviceB = otherDevice()
        deviceA.forEach((bytes, path) => files.set(path, bytes))
        await PluginStorage.remove("acme.backup.gone")
        await sync(cloud)
        expect(cloud.store.has(CloudBackupPlugins.pathFor("acme.backup.gone"))).toBe(false)
        expect(cloud.catalog()).toEqual({})
        files.clear()
        deviceB.forEach((bytes, path) => files.set(path, bytes))
        await sync(cloud)
        expect(files.has(keptFile("acme.backup.gone"))).toBe(false)
    })

    it("keeps a plugin installed again after its removal, on every device", async () => {
        const cloud = new FakeCloud()
        await PluginStorage.install(effectPlugin("acme.backup.again"), 1000)
        await sync(cloud)
        await PluginStorage.remove("acme.backup.again")
        await sync(cloud)
        await PluginStorage.install(effectPlugin("acme.backup.again"), Date.now() + 1000)
        await sync(cloud)
        expect(files.has(keptFile("acme.backup.again"))).toBe(true)
        expect(Object.keys(cloud.catalog())).toEqual(["acme.backup.again"])
        otherDevice()
        await sync(cloud)
        expect(files.has(keptFile("acme.backup.again"))).toBe(true)
    })

    it("a newer install of the same id replaces the older file on the other device", async () => {
        const cloud = new FakeCloud()
        await PluginStorage.install(effectPlugin("acme.backup.update", "1.0.0"), 1000)
        await sync(cloud)
        const deviceA = otherDevice()
        await sync(cloud)
        const deviceB = otherDevice()
        deviceA.forEach((bytes, path) => files.set(path, bytes))
        const newer = effectPlugin("acme.backup.update", "2.0.0")
        await PluginStorage.install(newer, 2000)
        await sync(cloud)
        expect(cloud.catalog()["acme.backup.update"]).toBe(2000)
        files.clear()
        deviceB.forEach((bytes, path) => files.set(path, bytes))
        await sync(cloud)
        expect(new Uint8Array(await PluginStorage.read("acme.backup.update"))).toEqual(new Uint8Array(newer))
        expect((await PluginStorage.storedAt()).get("acme.backup.update")).toBe(2000)
    })

    it("brings the older versions projects use to the other device and removes them everywhere", async () => {
        const cloud = new FakeCloud()
        const older = effectPlugin("acme.backup.builds", "1.0.0")
        const build = await PluginPackages.buildOf(older)
        const buildFile = `${PluginStorage.BuildsFolder}/${build}${PluginStorage.Extension}`
        await PluginStorage.install(older, 1000)
        await PluginStorage.install(effectPlugin("acme.backup.builds", "2.0.0"), 2000)
        await sync(cloud)
        const deviceA = otherDevice()
        await sync(cloud)
        expect(new Uint8Array(await PluginStorage.readBuild(build))).toEqual(new Uint8Array(older))
        const deviceB = otherDevice()
        deviceA.forEach((bytes, path) => files.set(path, bytes))
        await PluginStorage.removeBuild(build)
        await sync(cloud)
        expect(cloud.store.has(buildFile)).toBe(false)
        files.clear()
        deviceB.forEach((bytes, path) => files.set(path, bytes))
        expect(files.has(buildFile)).toBe(true)
        await sync(cloud)
        expect(files.has(buildFile)).toBe(false)
        expect(files.has(keptFile("acme.backup.builds"))).toBe(true)
    })

    it("does not bring back a version that became the newest again, sync after sync", async () => {
        const cloud = new FakeCloud()
        const [first, second] = [effectPlugin("acme.backup.back", "1.0.0"), effectPlugin("acme.backup.back", "2.0.0")]
        const build = await PluginPackages.buildOf(first)
        await PluginStorage.install(first, 1000)
        await PluginStorage.install(second, 2000)
        await sync(cloud)
        await PluginStorage.install(first, 3000)
        const downloads = vi.spyOn(cloud, "download")
        await sync(cloud)
        expect(downloads.mock.calls.some(([path]) => path.includes(build))).toBe(false)
        expect((await PluginStorage.buildsStoredAt()).has(build)).toBe(false)
    })

    it("keeps the version this device used when the same sync replaces it, although another device deleted it", async () => {
        const cloud = new FakeCloud()
        const [first, second] = [effectPlugin("acme.backup.used", "1.0.0"), effectPlugin("acme.backup.used", "2.0.0")]
        const build = await PluginPackages.buildOf(first)
        await PluginStorage.install(first, 1000)
        await PluginStorage.install(second, 2000)
        await PluginStorage.removeBuild(build)
        await sync(cloud)
        otherDevice()
        await PluginStorage.install(first, 1000)
        await new Promise(resolve => setTimeout(resolve, 2))
        await sync(cloud)
        expect(new Uint8Array(await PluginStorage.read("acme.backup.used"))).toEqual(new Uint8Array(second))
        expect(new Uint8Array(await PluginStorage.readBuild(build))).toEqual(new Uint8Array(first))
    })

    it("keeps a version a project here uses although another device deleted it, and brings it back to the backup", async () => {
        const cloud = new FakeCloud()
        const [first, second] = [effectPlugin("acme.backup.needed", "1.0.0"), effectPlugin("acme.backup.needed", "2.0.0")]
        const build = await PluginPackages.buildOf(first)
        const buildFile = `${PluginStorage.BuildsFolder}/${build}${PluginStorage.Extension}`
        await PluginStorage.install(first, 1000)
        await PluginStorage.install(second, 2000)
        await sync(cloud)
        const mine = new Map(files)
        await PluginStorage.removeBuild(build)
        await sync(cloud)
        expect(cloud.store.has(buildFile)).toBe(false)
        files.clear()
        mine.forEach((bytes, path) => files.set(path, bytes))
        files.set(`${ProjectPaths.Folder}/song/${ProjectPaths.ProjectFile}`, new Uint8Array(ProjectSkeleton.encode(projectWith(`acme.backup.needed:DeviceBox:${build}`))))
        await new Promise(resolve => setTimeout(resolve, 2))
        await sync(cloud)
        expect(files.has(buildFile)).toBe(true)
        expect(cloud.store.has(buildFile)).toBe(true)
    })

    it("keeps the newest version for the projects here when another device removed the plugin", async () => {
        const cloud = new FakeCloud()
        const only = effectPlugin("acme.backup.last", "1.0.0")
        const build = await PluginPackages.buildOf(only)
        await PluginStorage.install(only, 1000)
        await sync(cloud)
        const mine = new Map(files)
        await PluginStorage.remove("acme.backup.last")
        await sync(cloud)
        files.clear()
        mine.forEach((bytes, path) => files.set(path, bytes))
        files.set(`${ProjectPaths.Folder}/song/${ProjectPaths.ProjectFile}`, new Uint8Array(ProjectSkeleton.encode(projectWith(`acme.backup.last:DeviceBox:${build}`))))
        await sync(cloud)
        expect(files.has(keptFile("acme.backup.last"))).toBe(false)
        expect(new Uint8Array(await PluginStorage.readBuild(build))).toEqual(new Uint8Array(only))
    })

    it("keeps the version the open project uses, although no file names it yet", async () => {
        const cloud = new FakeCloud()
        const only = effectPlugin("acme.backup.open", "1.0.0")
        const build = await PluginPackages.buildOf(only)
        const buildFile = `${PluginStorage.BuildsFolder}/${build}${PluginStorage.Extension}`
        await PluginStorage.install(effectPlugin("acme.backup.open", "2.0.0"), 1000)
        await PluginStorage.installBeside(only, 1000)
        await sync(cloud)
        const mine = new Map(files)
        await PluginStorage.removeBuild(build)
        await sync(cloud)
        files.clear()
        mine.forEach((bytes, path) => files.set(path, bytes))
        PluginUses.installOpenNames(() => ["AudioUnitBox", `acme.backup.open:DeviceBox:${build}`])
        await sync(cloud).finally(() => PluginUses.installOpenNames(() => []))
        expect(files.has(buildFile)).toBe(true)
        // a room of an older openDAW, its names have no build
        const bound = PluginBindings.buildOf("acme.backup.open").unwrap("bound")
        PluginUses.installOpenNames(() => ["acme.backup.open:DeviceBox"])
        expect(await PluginUses.among([bound]).finally(() => PluginUses.installOpenNames(() => []))).toEqual([bound])
    })

    it("brings which version the names without one stand for, what a device recorded itself stays", async () => {
        const cloud = new FakeCloud()
        const [mine, theirs] = [UUID.toString(UUID.generate()), UUID.toString(UUID.generate())]
        cloud.store.set(CloudBackupPlugins.RemoteBindingsPath, bufferOf(encodeJson({"acme.bound.new": theirs, "acme.bound.known": theirs})))
        PluginBindings.bind("acme.bound.known", mine)
        PluginBindings.bind("acme.bound.mine", mine)
        await sync(cloud)
        expect(PluginBindings.buildOf("acme.bound.new").unwrap("new")).toBe(theirs)
        expect(PluginBindings.buildOf("acme.bound.known").unwrap("known")).toBe(mine)
        const remote = JSON.parse(new TextDecoder().decode(cloud.store.get(CloudBackupPlugins.RemoteBindingsPath)))
        expect([remote["acme.bound.known"], remote["acme.bound.mine"]]).toEqual([theirs, mine])
        cloud.uploads.length = 0
        await sync(cloud)
        expect(cloud.uploads).not.toContain(CloudBackupPlugins.RemoteBindingsPath)
    })

    it("names a plugin from the backup that does not install and carries on", async () => {
        const cloud = new FakeCloud()
        cloud.store.set(CloudBackupPlugins.pathFor("acme.backup.broken"), bufferOf(archive([{path: "plugin.json", bytes: encodeJson({})}])))
        cloud.store.set(CloudBackupPlugins.pathFor("acme.backup.fine"), effectPlugin("acme.backup.fine"))
        cloud.store.set(CloudBackupPlugins.RemoteCatalogPath, bufferOf(encodeJson({"acme.backup.broken": 1, "acme.backup.fine": 1})))
        await sync(cloud)
        expect(notified).toHaveLength(1)
        expect(notified[0]).toContain("acme.backup.broken")
        expect(PluginPackages.byId("acme.backup.fine").nonEmpty()).toBe(true)
    })
})
