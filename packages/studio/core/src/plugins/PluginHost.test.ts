// @vitest-environment node
// an app built on the SDK that installs its plugins itself and no loader of its own: what worked before plugins had versions still works
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest"
import {asInstanceOf, Option, RuntimeNotification, RuntimeNotifier, Terminable, UUID} from "@opendaw/lib-std"
import {Float32Field, PlaceholderBox, SchemaBox} from "@opendaw/lib-box"
import {PluginDevices, PluginResolver, ProjectSkeleton} from "@opendaw/studio-adapters"

vi.hoisted(() => Reflect.set(globalThis, "AudioWorkletNode", class {}))
const files = vi.hoisted(() => new Map<string, Uint8Array>())

vi.mock("../Workers", () => ({
    Workers: {
        Opfs: {
            exists: async (path: string) => files.has(path) || Array.from(files.keys()).some(key => key.startsWith(`${path}/`)),
            read: async (path: string) => files.get(path) ?? Promise.reject(new Error(`NotFound ${path}`)),
            write: async (path: string, bytes: Uint8Array) => {files.set(path, bytes.slice())},
            delete: async (path: string) => {files.delete(path)},
            list: async (folder: string) => Array.from(files.keys())
                .filter(path => path.startsWith(`${folder}/`))
                .map(path => ({name: path.substring(folder.length + 1), kind: "file"}))
        }
    }
}))

import {Project} from "../project/Project"
import {PluginLoader} from "./PluginLoader"
import {PluginPackages} from "./PluginPackages"
import {PluginStorage} from "./PluginStorage"
import {PluginTravel} from "./PluginTravel"
import {effectPlugin, withBuild} from "./PluginArchives.test-helper"

const asked: Array<string> = []

beforeAll(() => RuntimeNotifier.install({
    info: async () => {},
    approve: async (request: RuntimeNotification.ApproveRequest) => {
        asked.push(request.message)
        return true
    },
    progress: () => ({message: "", terminate: () => {}}) as RuntimeNotification.ProgressUpdater,
    notify: () => {}
}))

const env = {
    audioContext: undefined, audioWorklets: undefined, soundfontManager: undefined, soundfontService: undefined, sampleService: undefined,
    sampleManager: {
        getOrCreate: (uuid: UUID.Bytes) => ({
            data: Option.None, peaks: Option.None, uuid, state: {type: "idle"}, invalidate: () => {}, subscribe: () => Terminable.Empty
        }), record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
    }
} as unknown as Parameters<typeof Project.fromSkeleton>[0]

const Width = {10: {type: "float32", name: "width", value: 0.5, constraints: "unipolar", unit: "%"}}
const Depth = {...Width, 11: {type: "float32", name: "depth", value: 0.25, constraints: "unipolar", unit: "%"}}

// a file an earlier session kept, nothing runs yet
const keptBefore = (path: string, archive: ArrayBuffer) => files.set(`${PluginStorage.Folder}/${path}${PluginStorage.Extension}`, new Uint8Array(archive))
const versionOf = (key: string) => PluginPackages.byId(key).unwrap(key).manifest.version

// a project with one device of the plugin, width 0.75, saved by a session that ran the version `build`
const savedWith = async (archive: ArrayBuffer, build: string) => {
    const {manifest: {boxType}} = await PluginPackages.install(archive)
    const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
    boxGraph.beginTransaction()
    const device = PluginDevices.createStockEffect(boxGraph, boxType, primaryAudioUnitBox.audioEffects, 0, "Mine", {})
    asInstanceOf(device.field("width").unwrap("width"), Float32Field).setValue(0.75)
    boxGraph.endTransaction()
    return {bytes: withBuild(ProjectSkeleton.encode(boxGraph), await PluginPackages.buildOf(archive), build), uuid: device.address.uuid}
}

describe("an app that installs its plugins itself", () => {
    afterEach(() => {
        files.clear()
        asked.length = 0
    })

    it("runs what a bundle brought in an earlier session, without asking again", async () => {
        const [newest, older] = [effectPlugin("acme.host.again", "2.0.0"), effectPlugin("acme.host.again", "1.0.0")]
        const build = await PluginPackages.buildOf(older)
        keptBefore("acme.host.again", newest)
        keptBefore(`builds/${build}`, older)
        await PluginTravel.install([older, newest], true)
        expect(asked).toEqual([])
        expect(versionOf("acme.host.again")).toBe("2.0.0")
        expect(versionOf(`acme.host.again:${build}`)).toBe("1.0.0")
    })

    it("asks nothing and keeps its own version when a project brings the plugin", async () => {
        const [own, brought] = [effectPlugin("acme.host.own", "2.0.0"), effectPlugin("acme.host.own", "1.0.0")]
        await PluginPackages.install(own)
        await PluginTravel.install([own], true)
        expect(asked).toEqual([])
        await PluginTravel.install([brought], true)
        expect(asked).toEqual([])
        expect(versionOf("acme.host.own")).toBe("2.0.0")
        PluginResolver.install(PluginTravel.load, true)
        await PluginTravel.install([brought], true).finally(() => PluginResolver.install(PluginTravel.load))
        expect(asked).toHaveLength(1)
        expect(versionOf("acme.host.own")).toBe("2.0.0")
        expect(versionOf(`acme.host.own:${await PluginPackages.buildOf(brought)}`)).toBe("1.0.0")
    })

    it("opens a project of an earlier version with the one it has, value and all", async () => {
        const {bytes, uuid} = await savedWith(effectPlugin("acme.host.update", "1.0.1", Depth), UUID.toString(UUID.generate()))
        const project = await Project.loadAnyVersion(env, bytes)
        const device = asInstanceOf(project.boxGraph.findBox(uuid).unwrap("device"), SchemaBox)
        expect(device.name).toBe(PluginPackages.byId("acme.host.update").unwrap("own").manifest.boxType)
        expect(asInstanceOf(device.field("width").unwrap("width"), Float32Field).getValue()).toBe(0.75)
        expect(asInstanceOf(device.field("depth").unwrap("depth"), Float32Field).getValue()).toBe(0.25)
        const again = Project.load(env, bytes)
        expect(again.boxGraph.findBox(uuid).unwrap("device").name).toBe(device.name)
    })

    it("takes the earlier version when this device kept it", async () => {
        const older = effectPlugin("acme.host.held", "1.0.0", Width)
        const build = await PluginPackages.buildOf(older)
        const {bytes, uuid} = await savedWith(effectPlugin("acme.host.held", "2.0.0", Depth), build)
        keptBefore(`builds/${build}`, older)
        const project = await Project.loadAnyVersion(env, bytes)
        expect(project.boxGraph.findBox(uuid).unwrap("device").name).toBe(`acme.host.held:DeviceBox:${build}`)
        expect(versionOf("acme.host.held")).toBe("2.0.0")
    })

    it("opens a missing version as unavailable in an app that wants exact versions", async () => {
        const {bytes, uuid} = await savedWith(effectPlugin("acme.host.exact", "2.0.0", Width), UUID.toString(UUID.generate()))
        PluginResolver.install(PluginTravel.load, true)
        const project = await Project.loadAnyVersion(env, bytes).finally(() => PluginResolver.install(PluginTravel.load))
        expect(project.boxGraph.findBox(uuid).unwrap("device")).toBeInstanceOf(PlaceholderBox)
    })

    it("opens a project although a kept plugin does not install any more", async () => {
        const broken = effectPlugin("acme.host.broken", "1.0.0", {}, [{type: "box", class: {name: "other:LaneBox", fields: {}}}])
        keptBefore("acme.host.broken", broken)
        await PluginTravel.install([broken], true)
        expect(PluginPackages.byId("acme.host.broken").isEmpty()).toBe(true)
    })

    it("keeps the loader an app installed before", async () => {
        const load = vi.fn(async () => Option.None)
        PluginResolver.install(load, true)
        PluginResolver.installDefault(async () => Option.None)
        const {bytes} = await savedWith(effectPlugin("acme.host.loader", "2.0.0", Width), UUID.toString(UUID.generate()))
        await PluginResolver.resolve(ProjectSkeleton.graphChunk(bytes)).finally(() => PluginResolver.install(PluginTravel.load))
        expect(load).toHaveBeenCalled()
    })

    it("answers a peer only with the version it would send", async () => {
        const [older, newer] = [effectPlugin("acme.host.peer", "1.0.0"), effectPlugin("acme.host.peer", "2.0.0")]
        await PluginStorage.install(newer)
        await PluginStorage.installBeside(older)
        const idOf = async (archive: ArrayBuffer) =>
            PluginTravel.idOfAsset(await PluginTravel.assetIdOf(`acme.host.peer:${await PluginPackages.buildOf(archive)}`))
        expect((await idOf(newer)).unwrap("newer")).toBe("acme.host.peer")
        expect((await idOf(older)).isEmpty()).toBe(true)
        // removed in this session, it still runs
        await PluginStorage.remove("acme.host.peer")
        expect((await PluginTravel.idOfAsset(await PluginTravel.assetIdOf("acme.host.peer"))).unwrap("id")).toBe("acme.host.peer")
    })

    it("hands out the kept file when the running version has none", async () => {
        const kept = effectPlugin("acme.host.two", "1.0.0")
        keptBefore("acme.host.two", kept)
        await PluginPackages.install(effectPlugin("acme.host.two", "2.0.0"))
        expect(new Uint8Array((await PluginTravel.archivesOf(["acme.host.two"]))[0])).toEqual(new Uint8Array(kept))
    })

    it("offers a kept plugin for new devices once a local project loaded it", async () => {
        const kept = effectPlugin("acme.host.local", "1.0.0")
        const build = await PluginPackages.buildOf(kept)
        keptBefore("acme.host.local", kept)
        const boxType = `acme.host.local:DeviceBox:${build}`
        expect((await PluginTravel.load({pluginId: "acme.host.local", boxType, kind: "audio-effect"})).nonEmpty()).toBe(true)
        expect(versionOf("acme.host.local")).toBe("1.0.0")
    })

    it("loads and hands out a plugin that runs for a project only, by its id", async () => {
        const older = effectPlugin("acme.host.only", "1.0.0")
        const build = await PluginPackages.buildOf(older)
        keptBefore(`builds/${build}`, older)
        await PluginStorage.installBuild(older)
        expect(PluginPackages.byId("acme.host.only").isEmpty()).toBe(true)
        const ids = PluginLoader.idsOf([`acme.host.only:DeviceBox:${build}`])
        await PluginLoader.ensure(ids)
        expect(PluginLoader.isLoaded("acme.host.only")).toBe(true)
        expect(new Uint8Array((await PluginTravel.archivesOf(ids))[0])).toEqual(new Uint8Array(older))
    })

    it("reads the storage by the versions the projects name, not by the installed ones", async () => {
        const lost = UUID.toString(UUID.generate())
        const {bytes} = await savedWith(effectPlugin("acme.host.scan", "2.0.0", Width), lost)
        const namesOf = (exact: boolean) => ProjectSkeleton.decode(bytes, exact).boxGraph.boxes().map(({name}) => name)
        expect(namesOf(true)).toContain(`acme.host.scan:DeviceBox:${lost}`)
        expect(namesOf(false)).not.toContain(`acme.host.scan:DeviceBox:${lost}`)
    })

    it("finds the functions of before versions with their answers by id", async () => {
        const archive = effectPlugin("acme.host.api")
        const {manifest: {boxType}} = await PluginPackages.install(archive)
        await PluginStorage.keep("acme.host.api", archive, 1000)
        expect(PluginTravel.usedBy([boxType, "AudioUnitBox"])).toEqual(["acme.host.api"])
        expect(PluginLoader.idsOf([boxType])).toEqual(["acme.host.api"])
        expect(await PluginStorage.readableIds()).toContain("acme.host.api")
        expect(new Uint8Array(await PluginStorage.readLoaded("acme.host.api"))).toEqual(new Uint8Array(archive))
        expect((await PluginTravel.archivesOf(["acme.host.api"]))[0].byteLength).toBe(archive.byteLength)
        expect((await PluginTravel.idOfAsset(await PluginTravel.assetIdOf("acme.host.api"))).unwrap("id")).toBe("acme.host.api")
    })
})
