// @vitest-environment node
// plans/done/project-plugins-travel.md phase 3: a shared folder carries the .odplug plugins and local WebCLAP bundles a
// project uses, opening asks once before plugins install, Cancel opens nothing, deleting collects unused files.
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest"
import {Errors, Option, Progress, RuntimeNotification, RuntimeNotifier, Terminable, UUID} from "@opendaw/lib-std"
import {PluginDevices, PluginResolver, ProjectSkeleton} from "@opendaw/studio-adapters"

// the project index reaches classes extending AudioWorkletNode, node has none
vi.hoisted(() => Reflect.set(globalThis, "AudioWorkletNode", class {}))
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
                .map(path => ({name: path.substring(folder.length + 1).split("/")[0], kind: "file"}))
        }
    }
}))

import {CloudHandler} from "./CloudHandler"
import {SharedFolderSync} from "./SharedFolderSync"
import type {ProjectEnv} from "../project/ProjectEnv"
import {PluginPackages} from "../plugins/PluginPackages"
import {PluginStorage} from "../plugins/PluginStorage"
import {WclapStorage} from "../wclap/WclapStorage"
import {PluginTravel} from "../plugins/PluginTravel"
import {bufferOf, effectPlugin, withBuild} from "../plugins/PluginArchives.test-helper"

class FakeCloud implements CloudHandler {
    readonly store = new Map<string, ArrayBuffer>()
    async upload(path: string, data: ArrayBuffer): Promise<void> {this.store.set(path, data)}
    async exists(path: string): Promise<boolean> {return this.store.has(path)}
    async download(path: string): Promise<ArrayBuffer> {
        const data = this.store.get(path)
        if (data === undefined) {throw new Errors.FileNotFound(path)}
        return data
    }
    async list(path: string): Promise<string[]> {
        const prefix = path.length === 0 ? "" : `${path}/`
        return Array.from(new Set(Array.from(this.store.keys())
            .filter(key => key.startsWith(prefix)).map(key => key.substring(prefix.length).split("/")[0])))
    }
    async delete(path: string): Promise<void> {
        Array.from(this.store.keys()).filter(key => key === path || key.startsWith(`${path}/`)).forEach(key => this.store.delete(key))
    }
    async alive(): Promise<void> {}
}

const createEnv = (): ProjectEnv => ({
    audioContext: undefined, audioWorklets: undefined,
    sampleManager: {
        getOrCreate: (uuid: UUID.Bytes) => ({
            get data() {return Option.None},
            get peaks() {return Option.None},
            get uuid() {return uuid},
            get state() {return {type: "idle"} as const},
            invalidate() {},
            subscribe: () => Terminable.Empty
        }),
        record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
    },
    soundfontManager: undefined, sampleService: undefined, soundfontService: undefined
}) as unknown as ProjectEnv

const asked: Array<string> = []
const answer = {approve: true}

beforeAll(() => RuntimeNotifier.install({
    info: async () => {},
    approve: async (request: RuntimeNotification.ApproveRequest) => {
        asked.push(request.message)
        return answer.approve
    },
    progress: () => ({message: "", terminate: () => {}}) as RuntimeNotification.ProgressUpdater,
    notify: () => {}
}))

const json = (value: unknown): ArrayBuffer => bufferOf(new TextEncoder().encode(JSON.stringify(value)))

// a shared project as another student saved it: its file, its meta and its catalogue entry
const sharedProject = async (cloud: FakeCloud, entry: Partial<SharedFolderSync.CatalogEntry>): Promise<UUID.Bytes> => {
    const {Project} = await import("../project/Project")
    const {ProjectMeta} = await import("../project/ProjectMeta")
    const project = Project.fromSkeleton(createEnv(), ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false}))
    const uuid = UUID.generate()
    const folder = `openDAW/projects/${UUID.toString(uuid)}`
    cloud.store.set(`${folder}/project.od`, project.toArrayBuffer() as ArrayBuffer)
    cloud.store.set(`${folder}/meta.json`, json(ProjectMeta.init()))
    const catalog = await SharedFolderSync.readCatalog(cloud)
    catalog.projects[UUID.toString(uuid)] = {meta: {name: "Shared", modified: "", created: "", tags: [], description: ""},
        samples: [], soundfonts: [], ...entry}
    cloud.store.set("openDAW/index.json", json(catalog))
    return uuid
}

describe("SharedFolderSync with plugins and WebCLAPs", () => {
    afterEach(() => {
        files.clear()
        asked.length = 0
        answer.approve = true
    })

    it("opens a project of a catalogue written before plugins travelled", async () => {
        const cloud = new FakeCloud()
        const uuid = await sharedProject(cloud, {})
        const profile = await SharedFolderSync.openProject(createEnv(), cloud, uuid, Progress.Empty)
        expect(UUID.equals(profile.uuid, uuid)).toBe(true)
        expect(asked).toHaveLength(0)
    })

    it("asks once, installs the project's plugins and stores its WebCLAP bundles", async () => {
        const cloud = new FakeCloud()
        cloud.store.set("openDAW/assets/plugins/acme.shared/plugin.odplug", effectPlugin("acme.shared"))
        const bundle = bufferOf(new Uint8Array([1, 2, 3, 4]))
        const wclapId = WclapStorage.idOf(await WclapStorage.urlFor(bundle))
        cloud.store.set(`openDAW/assets/wclaps/${wclapId}/${WclapStorage.FileName}`, bundle)
        const uuid = await sharedProject(cloud, {plugins: ["acme.shared"], wclaps: [wclapId]})
        await SharedFolderSync.openProject(createEnv(), cloud, uuid, Progress.Empty)
        expect(asked).toHaveLength(1)
        expect(PluginPackages.byId("acme.shared").nonEmpty()).toBe(true)
        expect(files.has(`${PluginStorage.Folder}/acme.shared${PluginStorage.Extension}`)).toBe(true)
        expect(await WclapStorage.exists(wclapId)).toBe(true)
    })

    it("opens nothing on Cancel", async () => {
        answer.approve = false
        const cloud = new FakeCloud()
        cloud.store.set("openDAW/assets/plugins/acme.shared.no/plugin.odplug", effectPlugin("acme.shared.no"))
        const uuid = await sharedProject(cloud, {plugins: ["acme.shared.no"]})
        await expect(SharedFolderSync.openProject(createEnv(), cloud, uuid, Progress.Empty)).rejects.toSatisfy(Errors.isAbort)
        expect(PluginPackages.byId("acme.shared.no").isEmpty()).toBe(true)
    })

    it("refuses a WebCLAP bundle whose content does not match its id", async () => {
        const cloud = new FakeCloud()
        const wclapId = "0".repeat(64)
        cloud.store.set(`openDAW/assets/wclaps/${wclapId}/${WclapStorage.FileName}`, bufferOf(new Uint8Array([9])))
        const uuid = await sharedProject(cloud, {wclaps: [wclapId]})
        await expect(SharedFolderSync.openProject(createEnv(), cloud, uuid, Progress.Empty)).rejects.toThrow(/does not match its id/)
    })

    // a project whose device has a version that is on no device here, `running` is installed
    const saveWithout = async (cloud: FakeCloud, uuid: UUID.Bytes, id: string, lost: string): Promise<number> => {
        const {Project} = await import("../project/Project")
        const {ProjectMeta} = await import("../project/ProjectMeta")
        const {ProjectProfile} = await import("../project/ProjectProfile")
        const running = effectPlugin(id, "2.0.0")
        await PluginStorage.install(running)
        const build = await PluginPackages.buildOf(running)
        const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
        boxGraph.beginTransaction()
        PluginDevices.createStockEffect(boxGraph, `${id}:DeviceBox:${build}`, primaryAudioUnitBox.audioEffects, 0, "Lost", {})
        boxGraph.endTransaction()
        PluginResolver.install(PluginTravel.load, true)
        const project = await Project.loadAnyVersion(createEnv(), withBuild(ProjectSkeleton.encode(boxGraph), build, lost))
        expect(project.boxGraph.boxes().some(({name}) => name === `${id}:DeviceBox:${lost}`)).toBe(true)
        return SharedFolderSync.saveProject(cloud, new ProjectProfile(uuid, project, ProjectMeta.init(), Option.None), () => {})
    }

    it("keeps the folder's file of a version this device does not have when the project is saved", async () => {
        const cloud = new FakeCloud()
        const lost = UUID.toString(UUID.generate())
        const file = `openDAW/assets/plugins/acme.lost.a-${lost}/plugin.odplug`
        cloud.store.set(file, effectPlugin("acme.lost.a"))
        const uuid = await sharedProject(cloud, {plugins: [`acme.lost.a-${lost}`]})
        expect(await saveWithout(cloud, uuid, "acme.lost.a", lost)).toBe(0)
        expect(cloud.store.has(file)).toBe(true)
        expect((await SharedFolderSync.readCatalog(cloud)).projects[UUID.toString(uuid)].plugins).toEqual([`acme.lost.a-${lost}`])
    })

    it("keeps the file of an entry from before versions, and counts a version nobody has as not uploaded", async () => {
        const cloud = new FakeCloud()
        cloud.store.set("openDAW/assets/plugins/acme.lost.b/plugin.odplug", effectPlugin("acme.lost.b"))
        const uuid = await sharedProject(cloud, {plugins: ["acme.lost.b"]})
        expect(await saveWithout(cloud, uuid, "acme.lost.b", UUID.toString(UUID.generate()))).toBe(0)
        expect(cloud.store.has("openDAW/assets/plugins/acme.lost.b/plugin.odplug")).toBe(true)
        expect(await saveWithout(cloud, UUID.generate(), "acme.lost.c", UUID.toString(UUID.generate()))).toBe(1)
    })

    it("deletes plugin and WebCLAP files no other project uses", async () => {
        const cloud = new FakeCloud()
        cloud.store.set("openDAW/assets/plugins/acme.kept/plugin.odplug", effectPlugin("acme.kept"))
        cloud.store.set("openDAW/assets/plugins/acme.orphan/plugin.odplug", effectPlugin("acme.orphan"))
        cloud.store.set("openDAW/assets/wclaps/aaaa/bundle.tar.gz", bufferOf(new Uint8Array([1])))
        await sharedProject(cloud, {plugins: ["acme.kept"]})
        const removed = await sharedProject(cloud, {plugins: ["acme.kept", "acme.orphan"], wclaps: ["aaaa"]})
        await SharedFolderSync.deleteProject(cloud, removed)
        expect(cloud.store.has("openDAW/assets/plugins/acme.kept/plugin.odplug")).toBe(true)
        expect(cloud.store.has("openDAW/assets/plugins/acme.orphan/plugin.odplug")).toBe(false)
        expect(cloud.store.has("openDAW/assets/wclaps/aaaa/bundle.tar.gz")).toBe(false)
    })
})
