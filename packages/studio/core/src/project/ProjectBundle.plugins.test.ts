// @vitest-environment node
// plans/done/project-plugins-travel.md phase 1: a bundle carries the .odplug plugins its project uses, opening it asks once
// before they install, Cancel opens nothing, an installed id is kept.
import {afterEach, beforeAll, describe, expect, it, vi} from "vitest"
import JSZip from "jszip"
import {Errors, Option, RuntimeNotification, RuntimeNotifier, Terminable, UUID} from "@opendaw/lib-std"
import {PluginDevices, ProjectSkeleton} from "@opendaw/studio-adapters"

const files = vi.hoisted(() => new Map<string, Uint8Array>())

vi.mock("../Workers", () => ({
    Workers: {
        Opfs: {
            exists: async (path: string) => files.has(path),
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

import type {ProjectEnv} from "./ProjectEnv"
import {ProjectBundle} from "./ProjectBundle"
import {ProjectProfile} from "./ProjectProfile"
import {ProjectMeta} from "./ProjectMeta"
import {PluginPackages} from "../plugins/PluginPackages"
import {PluginStorage} from "../plugins/PluginStorage"
import {PluginTravel} from "../plugins/PluginTravel"
import {effectPlugin} from "../plugins/PluginArchives.test-helper"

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

// the answer the next approve gives, and every approve message asked so far
const asked: Array<string> = []
const answer = {approve: true}

beforeAll(() => RuntimeNotifier.install({
    info: async () => {},
    approve: async (request: RuntimeNotification.ApproveRequest) => {
        asked.push(request.message)
        return answer.approve
    },
    progress: () => ({message: "", terminate: () => {}}),
    notify: () => {}
}))

const bundleWith = async (plugins: Record<string, ArrayBuffer>): Promise<ArrayBuffer> => {
    const {Project} = await import("./Project")
    const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
    const project = Project.fromSkeleton(createEnv(), skeleton)
    const encoded = await ProjectBundle.encode(new ProjectProfile(UUID.generate(), project, ProjectMeta.init(), Option.None), () => {})
    const zip = await JSZip.loadAsync(encoded)
    Object.entries(plugins).forEach(([id, bytes]) => zip.file(`${PluginStorage.Folder}/${id}${PluginStorage.Extension}`, bytes))
    return zip.generateAsync({type: "arraybuffer"})
}

describe("ProjectBundle with plugins", () => {
    afterEach(() => {
        asked.length = 0
        answer.approve = true
    })

    it("names the installed plugins a project uses, never a stock one", async () => {
        await PluginStorage.install(effectPlugin("acme.used"))
        expect(PluginTravel.usedBy(["acme.used:DeviceBox", "FoldDeviceBox", "AudioUnitBox", "acme.used:DeviceBox"]))
            .toEqual(["acme.used"])
        expect(PluginTravel.versionsUsedBy(["acme.used:DeviceBox", "FoldDeviceBox", "AudioUnitBox", "acme.used:DeviceBox"]))
            .toEqual([{id: "acme.used", build: await PluginPackages.buildOf(effectPlugin("acme.used"))}])
    })

    it("fails when a used plugin's file is not on this device", async () => {
        await expect(PluginTravel.archivesOf(["acme.nowhere"])).rejects.toThrow(/acme.nowhere is used but its file/)
    })

    it("asks once, then installs and keeps every plugin it brings", async () => {
        const bundle = await bundleWith({"acme.first": effectPlugin("acme.first"), "acme.second": effectPlugin("acme.second", "2.1")})
        await ProjectBundle.decode(createEnv(), bundle)
        expect(asked).toHaveLength(1)
        expect(asked[0]).toContain("Plugin acme.first 1.0.0, Plugin acme.second 2.1")
        expect(PluginPackages.byId("acme.first").nonEmpty()).toBe(true)
        expect(PluginPackages.byId("acme.second").nonEmpty()).toBe(true)
        expect(files.has(`${PluginStorage.Folder}/acme.first${PluginStorage.Extension}`)).toBe(true)
    })

    it("opens nothing and installs nothing on Cancel", async () => {
        answer.approve = false
        const bundle = await bundleWith({"acme.declined": effectPlugin("acme.declined")})
        const decoded = ProjectBundle.decode(createEnv(), bundle)
        await expect(decoded).rejects.toSatisfy(Errors.isAbort)
        expect(PluginPackages.byId("acme.declined").isEmpty()).toBe(true)
        expect(files.has(`${PluginStorage.Folder}/acme.declined${PluginStorage.Extension}`)).toBe(false)
    })

    it("installs the project's own version beside a newer one", async () => {
        await PluginStorage.install(effectPlugin("acme.kept", "1.0.0"))
        const installed = PluginPackages.byId("acme.kept").unwrap("acme.kept")
        const bundle = await bundleWith({"acme.kept": effectPlugin("acme.kept", "9.9.9")})
        await ProjectBundle.decode(createEnv(), bundle)
        expect(asked).toHaveLength(1)
        expect(PluginPackages.byId("acme.kept").unwrap("acme.kept")).toBe(installed)
        const build = await PluginPackages.buildOf(effectPlugin("acme.kept", "9.9.9"))
        expect(PluginPackages.byId(`acme.kept:${build}`).unwrap("version").manifest.version).toBe("9.9.9")
        await ProjectBundle.decode(createEnv(), bundle)
        expect(asked).toHaveLength(1)
    })

    it("names a used version that is not on this device before it leaves it out", async () => {
        const plugin = effectPlugin("acme.absent")
        await PluginStorage.install(plugin)
        const build = await PluginPackages.buildOf(plugin)
        const {Project} = await import("./Project")
        const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
        const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = skeleton
        boxGraph.beginTransaction()
        PluginDevices.createStockEffect(boxGraph, `acme.absent:DeviceBox:${build}`, primaryAudioUnitBox.audioEffects, 0, "Absent", {})
        boxGraph.endTransaction()
        const profile = new ProjectProfile(UUID.generate(), Project.fromSkeleton(createEnv(), skeleton), ProjectMeta.init(), Option.None)
        const carried = Object.keys((await JSZip.loadAsync(await ProjectBundle.encode(profile, () => {}))).files)
        expect(carried).toContain(`${PluginStorage.Folder}/acme.absent${PluginStorage.Extension}`)
        expect(asked).toEqual([])
        files.delete(`${PluginStorage.Folder}/acme.absent${PluginStorage.Extension}`)
        await ProjectBundle.encode(profile, () => {})
        expect(asked[0]).toContain("not on this device: Plugin acme.absent.")
        answer.approve = false
        await expect(ProjectBundle.encode(profile, () => {})).rejects.toSatisfy(Errors.isAbort)
    })

    it("writes no plugins folder for a project of stock devices, the community accepts only known entries", async () => {
        const {Project} = await import("./Project")
        const project = Project.fromSkeleton(createEnv(), ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false}))
        const encoded = await ProjectBundle.encode(new ProjectProfile(UUID.generate(), project, ProjectMeta.init(), Option.None), () => {})
        const names = Object.keys((await JSZip.loadAsync(encoded)).files)
        expect(names.filter(name => name.startsWith(PluginStorage.Folder))).toEqual([])
    })

    it("carries the file of a used plugin in the bundle", async () => {
        const plugin = effectPlugin("acme.carried")
        await PluginStorage.install(plugin)
        const archives = await PluginTravel.archivesOf(PluginTravel.usedBy(["acme.carried:DeviceBox"]))
        expect(archives).toHaveLength(1)
        expect(new Uint8Array(archives[0])).toEqual(new Uint8Array(plugin))
    })
})
