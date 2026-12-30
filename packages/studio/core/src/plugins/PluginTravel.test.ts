// @vitest-environment node
// plans/done/project-plugins-travel.md phase 4: in a live room a missing plugin comes from a peer and installs without
// asking, outside a room nothing is fetched.
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest"
import {Errors, RuntimeNotification, RuntimeNotifier} from "@opendaw/lib-std"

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

import {PluginTravel} from "./PluginTravel"
import {PluginPackages} from "./PluginPackages"
import {PluginStorage} from "./PluginStorage"
import {effectPlugin} from "./PluginArchives.test-helper"

const asked: Array<string> = []
const notified: Array<string> = []

beforeAll(() => RuntimeNotifier.install({
    info: async () => {},
    approve: async (request: RuntimeNotification.ApproveRequest) => {
        asked.push(request.message)
        return true
    },
    progress: () => ({message: "", terminate: () => {}}) as RuntimeNotification.ProgressUpdater,
    notify: (request: RuntimeNotification.NotifyRequest) => {notified.push(request.message)}
}))

const refOf = (pluginId: string) => ({boxType: `${pluginId}:DeviceBox`, pluginId, kind: "audio-effect" as const})

describe("PluginTravel in a live room", () => {
    afterEach(() => {
        PluginTravel.installRemote(undefined)
        files.clear()
        asked.length = 0
        notified.length = 0
    })

    it("fetches nothing outside a room", async () => {
        expect((await PluginTravel.load(refOf("acme.room.none"))).isEmpty()).toBe(true)
        expect(notified).toEqual([])
    })

    it("installs a peer's plugin without asking and hands its schemas to the resolver", async () => {
        const requested: Array<string> = []
        PluginTravel.installRemote(async id => {
            requested.push(id)
            return effectPlugin(id)
        })
        const schemas = await PluginTravel.load(refOf("acme.room.peer"))
        expect(requested).toEqual(["acme.room.peer"])
        expect(asked).toEqual([])
        expect(schemas.unwrap("schemas").map(({class: {name}}) => name)).toEqual([`acme.room.peer:DeviceBox:${await PluginPackages.buildOf(effectPlugin("acme.room.peer"))}`])
        expect(PluginPackages.byId("acme.room.peer").nonEmpty()).toBe(true)
        expect(files.has(`${PluginStorage.Folder}/acme.room.peer${PluginStorage.Extension}`)).toBe(true)
    })

    it("says so when nobody in the room holds the plugin", async () => {
        PluginTravel.installRemote(() => Promise.reject(new Error("no peer")))
        expect((await PluginTravel.load(refOf("acme.room.missing"))).isEmpty()).toBe(true)
        expect(notified).toEqual(["Nobody in this room holds the plugin acme.room.missing."])
    })

    it("refuses a plugin sent for another id and installs nothing", async () => {
        PluginTravel.installRemote(async () => effectPlugin("acme.room.other"))
        await expect(PluginTravel.load(refOf("acme.room.asked"))).rejects.toBeInstanceOf(Errors.Warning)
        expect(PluginPackages.byId("acme.room.other").isEmpty()).toBe(true)
    })

    it("finds a kept plugin by the asset id peers ask for", async () => {
        await PluginStorage.install(effectPlugin("acme.room.served"))
        const build = await PluginPackages.buildOf(effectPlugin("acme.room.served"))
        const version = {id: "acme.room.served", build}
        const assetOf = async (key: string) => PluginTravel.versionOfAsset(await PluginTravel.assetIdOf(key))
        expect((await assetOf("acme.room.served")).unwrap("by id")).toEqual(version)
        expect((await assetOf(`acme.room.served:${build}`)).unwrap("by build")).toEqual(version)
        expect((await assetOf("acme.room.unknown")).isEmpty()).toBe(true)
    })

    it("fetches exactly the version a box names and refuses another one", async () => {
        const wanted = effectPlugin("acme.room.exact", "1.0.0")
        const build = await PluginPackages.buildOf(wanted)
        const ref = {...refOf("acme.room.exact"), boxType: `acme.room.exact:DeviceBox:${build}`}
        PluginTravel.installRemote(async () => effectPlugin("acme.room.exact", "2.0.0"))
        expect((await PluginTravel.load(ref)).isEmpty()).toBe(true)
        PluginTravel.installRemote(async () => wanted)
        expect((await PluginTravel.load(ref)).unwrap("schemas")[0].class.name).toBe(ref.boxType)
    })

    it("takes an older version of an installed plugin from the Community, a plugin that is not installed is not fetched", async () => {
        const older = effectPlugin("acme.community", "1.0.0")
        const build = await PluginPackages.buildOf(older)
        const requested: Array<string> = []
        PluginTravel.installCommunity(async id => {
            requested.push(id)
            return older
        })
        const ref = {...refOf("acme.community"), boxType: `acme.community:DeviceBox:${build}`}
        expect((await PluginTravel.load(ref)).isEmpty()).toBe(true)
        expect(requested).toEqual([])
        await PluginStorage.install(effectPlugin("acme.community", "2.0.0"))
        expect((await PluginTravel.load(ref)).nonEmpty()).toBe(true)
        expect(requested).toEqual([build])
        expect(PluginPackages.byId("acme.community").unwrap("newest").manifest.version).toBe("2.0.0")
        PluginTravel.installCommunity(undefined)
    })
})
