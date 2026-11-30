// @vitest-environment node
import {afterEach, describe, expect, it, vi} from "vitest"
import JSZip from "jszip"
import {Option, panic, Terminable, UUID} from "@opendaw/lib-std"
import {WclapDeviceBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton} from "@opendaw/studio-adapters"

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
            write: async (path: string, bytes: Uint8Array) => {files.set(path, bytes.slice())}
        }
    }
}))

import type {ProjectEnv} from "./ProjectEnv"
import {ProjectBundle} from "./ProjectBundle"
import {ProjectProfile} from "./ProjectProfile"
import {ProjectMeta} from "./ProjectMeta"
import {EffectFactories} from "../EffectFactories"
import {WclapStorage} from "../wclap/WclapStorage"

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

const profileWithWclaps = async (urls: ReadonlyArray<string>): Promise<ProjectProfile> => {
    const {Project} = await import("./Project")
    const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
    const project = Project.fromSkeleton(createEnv(), skeleton)
    project.boxGraph.beginTransaction()
    urls.forEach(url => {
        const device = EffectFactories.AudioNamed.Wclap.create(project, skeleton.mandatoryBoxes.primaryAudioUnitBox.audioEffects, 0)
        if (!(device instanceof WclapDeviceBox)) {return panic("expected a WclapDeviceBox")}
        device.url.setValue(url)
        device.clapId.setValue("uk.co.signalsmith.basics.reverb")
    })
    project.boxGraph.endTransaction()
    return new ProjectProfile(UUID.generate(), project, ProjectMeta.init(), Option.None)
}

const wclapEntries = async (bundle: ArrayBuffer): Promise<Array<string>> =>
    Object.keys((await JSZip.loadAsync(bundle)).files).filter(path => path.startsWith(`${WclapStorage.Folder}/`) && !path.endsWith("/"))

describe("ProjectBundle with WebCLAP bundles", () => {
    afterEach(() => files.clear())

    it("includes every stored bundle", async () => {
        const url = await WclapStorage.store(new Uint8Array(64).fill(7).buffer)
        const bundle = await ProjectBundle.encode(await profileWithWclaps([url]), () => {})
        const id = WclapStorage.idOf(url)
        expect((await wclapEntries(bundle)).toSorted())
            .toStrictEqual([`${WclapStorage.Folder}/${id}/${WclapStorage.MetaFileName}`, WclapStorage.pathOf(id)].toSorted())
    })

    it("names each bundle's plugins in its meta.json", async () => {
        const url = await WclapStorage.store(new Uint8Array(64).fill(7).buffer)
        const profile = await profileWithWclaps([url])
        const device = profile.project.boxGraph.boxes().find(box => box instanceof WclapDeviceBox)
        if (!(device instanceof WclapDeviceBox)) {return panic("expected a WclapDeviceBox")}
        const bundle = await ProjectBundle.encode(profile, () => {})
        const meta = (await JSZip.loadAsync(bundle))
            .file(`${WclapStorage.Folder}/${WclapStorage.idOf(url)}/${WclapStorage.MetaFileName}`)
        expect(JSON.parse(await meta!.async("text"))).toStrictEqual({
            plugins: [{clapId: "uk.co.signalsmith.basics.reverb", name: device.label.getValue()}]
        })
    })

    it("imports a bundle from an .odb as freshly stored", async () => {
        vi.useFakeTimers({toFake: ["Date"], now: 5000})
        const url = await WclapStorage.store(new Uint8Array(64).fill(7).buffer)
        const bundle = await ProjectBundle.encode(await profileWithWclaps([url]), () => {})
        files.clear()
        vi.setSystemTime(9000)
        await ProjectBundle.decode(createEnv(), bundle)
        const id = WclapStorage.idOf(url)
        expect(await WclapStorage.exists(id)).toBe(true)
        expect(await WclapStorage.storedAt(id)).toBe(9000)
        vi.useRealTimers()
    })

    it("fills meta fields an imported bundle lacks (live error 1193)", async () => {
        const {Project} = await import("./Project")
        const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
        const project = Project.fromSkeleton(createEnv(), skeleton)
        expect(project.rootBox.projectMeta.targetVertex.isEmpty()).toBe(true)
        const zip = new JSZip()
        zip.file("version", "1")
        zip.file("uuid", UUID.generate(), {binary: true})
        zip.file("project.od", project.toArrayBuffer() as ArrayBuffer, {binary: true})
        zip.file("meta.json", JSON.stringify({name: "VID03 poc", created: "2026-10-28T14:17:30.258Z"}))
        const profile = await ProjectBundle.decode(createEnv(), await zip.generateAsync({type: "arraybuffer"}))
        expect(profile.meta.name).toBe("VID03 poc")
        expect(profile.meta.tags).toStrictEqual([])
        expect(profile.meta.artist).toBe("")
        expect(profile.meta.description).toBe("")
    })

    it("exports the project without a bundle that is not stored", async () => {
        const stored = await WclapStorage.store(new Uint8Array(64).fill(7).buffer)
        const missing = await WclapStorage.urlFor(new Uint8Array(64).fill(9).buffer)
        const bundle = await ProjectBundle.encode(await profileWithWclaps([stored, missing]), () => {})
        expect((await wclapEntries(bundle)).filter(path => !path.includes(WclapStorage.idOf(missing))).length)
            .toBe(2)
        expect((await wclapEntries(bundle)).some(path => path.includes(WclapStorage.idOf(missing)))).toBe(false)
    })
})
