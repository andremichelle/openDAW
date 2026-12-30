// plans/plugin-versions.md section 4: a project about to open moves to the version measured to sound the same, everything else stays
import {beforeAll, beforeEach, describe, expect, it, vi} from "vitest"
import {Option, RuntimeNotifier, Terminable, UUID} from "@opendaw/lib-std"

vi.hoisted(() => {
    if (Reflect.get(globalThis, "AudioWorkletNode") === undefined) {Reflect.set(globalThis, "AudioWorkletNode", class {})}
})

vi.mock("@opendaw/lib-dom", async importOriginal => {
    const original = await importOriginal<typeof import("@opendaw/lib-dom")>()
    return {...original, Html: {...original.Html, adoptStyleSheet: (_css: string, prefix?: string) => prefix ?? "C"}}
})

import {PluginDevices, PluginManifest, PluginResolver, ProjectSkeleton} from "@opendaw/studio-adapters"
import {PluginPackages, PluginStorage, Project, ProjectCopies} from "@opendaw/studio-core"
import {effectPlugin, withBuild} from "../../../../studio/core/src/plugins/PluginArchives.test-helper"
import {CommunityAPI} from "@/opendaw-api/CommunityAPI"
import {WclapCatalog} from "@/opendaw-api/WclapCatalog"
import {Dialogs} from "@/ui/components/dialogs"
import type {StudioService} from "@/service/StudioService"
import {OdplugIndexEntry} from "@/opendaw-api/OdplugIndex"
import {SameSoundUpdates} from "@/service/SameSoundUpdates"
import {UpdateComparison} from "@/service/UpdateComparison"
import {UpdateNotes} from "@/service/UpdateNotes"
import {DeviceUpdates} from "@/service/DeviceUpdates"

const env = {
    audioContext: undefined, audioWorklets: undefined, soundfontManager: undefined, soundfontService: undefined, sampleService: undefined,
    sampleManager: {record: () => {}, invalidate: () => {}, remove: () => {}}
} as unknown as Parameters<typeof Project.fromSkeleton>[0]

describe("SameSoundUpdates", () => {
    const [older, newer] = ["1.0.0", "1.1.0"].map(version => new Uint8Array(effectPlugin("acme.quiet", version)).slice().buffer)
    const versions: { older: Option<PluginManifest> } = {older: Option.None}
    const entry = async (rest: Partial<OdplugIndexEntry>): Promise<OdplugIndexEntry> => ({
        uuid: UUID.toString(await UUID.sha256(newer)), id: "acme.quiet", name: "Quiet", version: "1.1.0", kind: "audio-effect", vendor: "",
        size: 1, url: "", description: "", license: "", supersedes: [UUID.toString(await UUID.sha256(older))], changes: "", compatible: true, measured: [], ...rest
    })
    const measured = async (status: UpdateNotes.Measured["status"]): Promise<UpdateNotes["measured"]> =>
        [{uuid: UUID.toString(await UUID.sha256(older)), status, reason: ""}]
    const projectOf = (): Project => {
        const {boxType} = versions.older.unwrap("older")
        const project = Project.fromSkeleton(env, ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false}))
        project.editing.modify(() => PluginDevices.createStockEffect(project.boxGraph, boxType, project.primaryAudioUnitBox.audioEffects, 0, "Quiet", {}))
        project.editing.clear()
        return project
    }
    const buildsOf = (project: Project): ReadonlyArray<string> => project.boxGraph.boxes().map(({name}) => name).filter(name => name.startsWith("acme.quiet:"))
    beforeAll(async () => {versions.older = Option.wrap((await PluginPackages.install(older)).manifest)})
    beforeEach(() => {
        vi.restoreAllMocks()
        vi.spyOn(console, "warn").mockImplementation(() => {})
        vi.spyOn(PluginStorage, "install").mockImplementation(async archive => ({type: "installed", plugin: await PluginPackages.install(archive)}))
        vi.spyOn(PluginStorage, "isInstalled").mockResolvedValue(true)
        vi.spyOn(PluginStorage, "holds").mockResolvedValue(true)
        vi.spyOn(CommunityAPI.get(), "loadOdplug").mockResolvedValue(newer)
    })

    it("leaves a device unless the author's word and the measurement agree, or without a connection", async () => {
        const project = projectOf()
        const before = buildsOf(project)
        const same = await measured("same")
        for (const rest of [{}, {measured: await measured("different")}, {measured: await measured("broken")},
            {compatible: false, measured: same}, {compatible: null, measured: same}]) {
            vi.spyOn(CommunityAPI.get(), "odplugs").mockResolvedValue({version: 1, plugins: [await entry(rest)]})
            await SameSoundUpdates.apply(project)
            expect(buildsOf(project)).toEqual(before)
        }
        vi.spyOn(CommunityAPI.get(), "odplugs").mockRejectedValue(new Error("offline"))
        await SameSoundUpdates.apply(project)
        expect(buildsOf(project)).toEqual(before)
    })
    it("leaves it when the download fails", async () => {
        const project = projectOf()
        const before = buildsOf(project)
        vi.spyOn(CommunityAPI.get(), "odplugs").mockResolvedValue({version: 1, plugins: [await entry({measured: await measured("same")})]})
        vi.spyOn(CommunityAPI.get(), "loadOdplug").mockRejectedValue(new Error("404"))
        await SameSoundUpdates.apply(project)
        expect(buildsOf(project)).toEqual(before)
    })
    it("moves it when both agree, with nothing to undo", async () => {
        const project = projectOf()
        const {uuid} = await entry({})
        vi.spyOn(CommunityAPI.get(), "odplugs").mockResolvedValue({version: 1, plugins: [await entry({measured: await measured("same")})]})
        await SameSoundUpdates.apply(project)
        expect(buildsOf(project)).toEqual([`acme.quiet:DeviceBox:${uuid}`])
        expect(project.editing.canUndo()).toBe(false)
    })
    it("moves one plugin although another one cannot be loaded", async () => {
        const project = projectOf()
        const {uuid} = await entry({})
        const same = await measured("same")
        const failing = await entry({uuid: UUID.toString(UUID.generate()), id: "acme.missing", name: "Missing", measured: same})
        vi.spyOn(CommunityAPI.get(), "odplugs").mockResolvedValue({version: 1, plugins: [failing, await entry({measured: same})]})
        vi.spyOn(CommunityAPI.get(), "loadOdplug").mockRejectedValue(new Error("404"))
        await SameSoundUpdates.apply(project)
        expect(buildsOf(project)).toEqual([`acme.quiet:DeviceBox:${uuid}`])
    })
    it("does not bring back a removed plugin, the project gets its version alone", async () => {
        await PluginPackages.install(older)
        const project = projectOf()
        vi.spyOn(PluginStorage, "isInstalled").mockResolvedValue(false)
        const beside = vi.spyOn(PluginStorage, "installBeside").mockImplementation(archive => PluginPackages.install(archive, false, false))
        const byId = PluginPackages.byId
        vi.spyOn(PluginPackages, "byId").mockImplementationOnce(() => Option.None).mockImplementation(byId)
        vi.spyOn(CommunityAPI.get(), "odplugs").mockResolvedValue({version: 1, plugins: [await entry({measured: await measured("same")})]})
        await SameSoundUpdates.apply(project)
        expect(buildsOf(project)).toEqual([`acme.quiet:DeviceBox:${(await entry({})).uuid}`])
        expect(beside).toHaveBeenCalledOnce()
        expect(PluginStorage.install).not.toHaveBeenCalled()
        await PluginPackages.install(newer)
    })
    it("keeps the version it moves to, also when a measurement already runs it", async () => {
        await PluginPackages.install(older)
        const project = projectOf()
        await PluginPackages.installTrial(newer)
        const {uuid} = await entry({})
        vi.spyOn(PluginStorage, "holds").mockResolvedValue(false)
        vi.spyOn(CommunityAPI.get(), "odplugs").mockResolvedValue({version: 1, plugins: [await entry({measured: await measured("same")})]})
        await SameSoundUpdates.apply(project)
        expect(buildsOf(project)).toEqual([`acme.quiet:DeviceBox:${uuid}`])
        expect(PluginStorage.install).toHaveBeenCalledOnce()
    })
    it("offers a device no version it is ahead of", async () => {
        const project = projectOf()
        const [device] = project.boxGraph.boxes().filter(({name}) => name.startsWith("acme.quiet:"))
        const lower = new Uint8Array(effectPlugin("acme.quiet", "0.9.0")).slice().buffer
        await PluginPackages.install(lower)
        expect(DeviceUpdates.offerOf(device).isEmpty()).toBe(true)
        await PluginPackages.install(newer)
        expect(DeviceUpdates.offerOf(device).nonEmpty()).toBe(true)
    })
    it("moves the project without replacing a version of one's own the Community does not know", async () => {
        const mine = new Uint8Array(effectPlugin("acme.quiet", "3.0.0")).slice().buffer
        const {manifest: {build}} = await PluginPackages.install(mine)
        const project = projectOf()
        const {uuid} = await entry({})
        const beside = vi.spyOn(PluginStorage, "installBeside").mockImplementation(archive => PluginPackages.install(archive, false, false))
        vi.spyOn(PluginPackages, "byId").mockImplementationOnce(() => Option.None)
        vi.spyOn(CommunityAPI.get(), "odplugs").mockResolvedValue({version: 1, plugins: [await entry({measured: await measured("same")})]})
        await SameSoundUpdates.apply(project)
        expect(buildsOf(project)).toEqual([`acme.quiet:DeviceBox:${uuid}`])
        expect(PluginStorage.install).not.toHaveBeenCalled()
        expect(beside).toHaveBeenCalledOnce()
        expect(PluginPackages.byId("acme.quiet").unwrap("newest").manifest.build).toBe(build)
        await PluginPackages.install(newer)
    })
    it("offers the installed newer version in the device's menu, for every device on the older one", () => {
        const project = projectOf()
        const [device] = project.boxGraph.boxes().filter(({name}) => name.startsWith("acme.quiet:"))
        const offer = DeviceUpdates.offerOf(device).unwrap("offer")
        expect([offer.name, offer.version]).toEqual(["Plugin acme.quiet", "1.1.0"])
        expect(offer.devices(project)).toEqual([device])
        expect(DeviceUpdates.offerOf(project.primaryAudioUnitBox).isEmpty()).toBe(true)
    })
    it("asks with the author's message and a warning where the measurement differs, and offers nothing that does not open", async () => {
        const project = projectOf()
        const [device] = project.boxGraph.boxes().filter(({name}) => name.startsWith("acme.quiet:"))
        const {uuid} = await entry({})
        const before = buildsOf(project)
        const profiles = {getValue: () => Option.None, subscribeOpened: () => Terminable.Empty, catchupAndSubscribe: (observer: (profile: Option<object>) => void) => {
            observer(Option.wrap({uuid: UUID.generate()}))
            return {terminate: () => {}}
        }}
        const service = {project, projectProfileService: profiles} as unknown as StudioService
        const approve = vi.spyOn(Dialogs, "approve").mockResolvedValue(false)
        const info = vi.spyOn(Dialogs, "info").mockResolvedValue(undefined)
        const offering = async (status: UpdateNotes.Measured["status"]) => {
            vi.spyOn(CommunityAPI.get(), "odplugs").mockResolvedValue({version: 1, plugins: [await entry({changes: "A deeper wobble.", measured: await measured(status)})]})
            DeviceUpdates.install(service)
            await vi.waitFor(() => expect(DeviceUpdates.offerOf(device).unwrap("offer").notes.measured[0]?.status).toBe(status))
            await DeviceUpdates.start(service, device)
        }
        vi.spyOn(WclapCatalog.get(), "all").mockResolvedValue([])
        vi.spyOn(ProjectCopies, "list").mockResolvedValue([])
        await offering("different")
        const {message = ""} = approve.mock.calls[0][0]
        expect(message).toContain("What changed:\nA deeper wobble.")
        expect(message).toContain("The author says it is backwards compatible.\n\nopenDAW compared both versions: they sound different.")
        await offering("broken")
        expect(approve).toHaveBeenCalledTimes(1)
        expect(info.mock.calls[0][0].headline).toBe("Update Not Possible")
        expect([buildsOf(project), uuid.length]).toEqual([before, 36])
    })
    it("measures what the Community did not, once, and does not update what cannot be measured", async () => {
        const project = projectOf()
        const [device] = project.boxGraph.boxes().filter(({name}) => name.startsWith("acme.quiet:"))
        const before = buildsOf(project)
        const profiles = {getValue: () => Option.None, subscribeOpened: () => Terminable.Empty, catchupAndSubscribe: (observer: (profile: Option<object>) => void) => {
            observer(Option.wrap({uuid: UUID.generate()}))
            return {terminate: () => {}}
        }}
        const service = {project, projectProfileService: profiles} as unknown as StudioService
        vi.spyOn(WclapCatalog.get(), "all").mockResolvedValue([])
        vi.spyOn(ProjectCopies, "list").mockResolvedValue([])
        vi.spyOn(CommunityAPI.get(), "odplugs").mockResolvedValue({version: 1, plugins: [await entry({})]})
        DeviceUpdates.install(service)
        await vi.waitFor(() => expect(DeviceUpdates.offerOf(device).unwrap("offer").notes.compatible).toBe(true))
        expect(DeviceUpdates.offerOf(device).unwrap("offer").notes.measured).toEqual([])
        vi.spyOn(PluginStorage, "readVersion").mockImplementation(async ({build}) =>
            build === UUID.toString(await UUID.sha256(older)) ? older : newer)
        const terminate = vi.fn()
        vi.spyOn(RuntimeNotifier, "progress").mockImplementation(() => ({message: "", terminate}))
        const approve = vi.spyOn(Dialogs, "approve").mockResolvedValue(false)
        const info = vi.spyOn(Dialogs, "info").mockResolvedValue(undefined)
        const compare = vi.spyOn(UpdateComparison, "compare").mockRejectedValue(new Error("no engine"))
        await DeviceUpdates.start(service, device)
        expect([approve.mock.calls.length, info.mock.calls[0][0].headline]).toEqual([0, "Update Not Possible"])
        expect(info.mock.calls[0][0].message).toContain("no engine")
        compare.mockResolvedValue({status: "different", reason: "differs by -20 dB"})
        await DeviceUpdates.start(service, device)
        await DeviceUpdates.start(service, device)
        expect(compare).toHaveBeenCalledTimes(2)
        expect(compare.mock.calls[1].slice(1, 4)).toEqual(["odplug", older, newer])
        expect(approve.mock.calls.map(([{message}]) => String(message).includes("they sound different (differs by -20 dB)."))).toEqual([true, true])
        expect(terminate).toHaveBeenCalledTimes(2)
        expect(buildsOf(project)).toEqual(before)
    })
    describe("of a version that is missing", () => {
        const openMissing = async () => {
            const project = projectOf()
            const {uuid} = await entry({})
            const oldBuild = UUID.toString(await UUID.sha256(older))
            const missing = UUID.toString(UUID.generate())
            PluginResolver.install(() => Promise.resolve(Option.None), true)
            const opened = await Project.loadAnyVersion(env, withBuild(ProjectSkeleton.encode(project.boxGraph), oldBuild, missing))
            const profile = {uuid: UUID.generate(), meta: {name: "Song"}, project: opened}
            const observers: Array<(profile: object) => void> = []
            const profiles = {
                getValue: () => Option.wrap(profile), catchupAndSubscribe: () => Terminable.Empty,
                subscribeOpened: (observer: (profile: object) => void) => {
                    observers.push(observer)
                    return Terminable.Empty
                }
            }
            const service = {project: opened, optProject: Option.wrap(opened), projectProfileService: profiles} as unknown as StudioService
            vi.spyOn(WclapCatalog.get(), "all").mockResolvedValue([])
            vi.spyOn(ProjectCopies, "list").mockResolvedValue([])
            const write = vi.spyOn(ProjectCopies, "write").mockResolvedValue({id: "copy", name: "Song", project: "", label: "", created: 0})
            vi.spyOn(RuntimeNotifier, "progress").mockImplementation(() => ({message: "", terminate: () => {}}))
            vi.spyOn(RuntimeNotifier, "notify").mockImplementation(() => {})
            DeviceUpdates.install(service)
            return {opened, service, write, open: () => observers.forEach(observer => observer(profile)), missing, newest: `acme.quiet:DeviceBox:${uuid}`}
        }

        it("asks when the project opens, and leaves it as it is on Cancel", async () => {
            const {opened, write, open, missing} = await openMissing()
            const approve = vi.spyOn(Dialogs, "approve").mockResolvedValue(false)
            open()
            await vi.waitFor(() => expect(approve).toHaveBeenCalledOnce())
            expect(approve.mock.calls[0][0].headline).toBe("Switch to Plugin acme.quiet 1.1.0")
            expect(approve.mock.calls[0][0].message).toContain("cannot compare the two")
            expect(buildsOf(opened)).toEqual([`acme.quiet:DeviceBox:${missing}`])
            expect(write).not.toHaveBeenCalled()
        })

        it("switches from the device's menu after it kept a copy, without a comparison", async () => {
            const {opened, service, write, newest} = await openMissing()
            const [device] = opened.boxGraph.boxes().filter(({name}) => name.startsWith("acme.quiet:"))
            const compare = vi.spyOn(UpdateComparison, "compare")
            vi.spyOn(Dialogs, "approve").mockResolvedValue(true)
            const info = vi.spyOn(Dialogs, "info").mockResolvedValue(undefined)
            await DeviceUpdates.start(service, device)
            expect(info.mock.calls).toEqual([])
            expect(buildsOf(opened)).toEqual([newest])
            expect(write).toHaveBeenCalledOnce()
            expect(compare).not.toHaveBeenCalled()
        })
    })
})
