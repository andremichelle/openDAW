// @vitest-environment node
import {afterEach, describe, expect, it, vi} from "vitest"
import JSZip from "jszip"
import {Errors, Notifier, Observer, Option, RuntimeNotifier, Terminable, UUID} from "@opendaw/lib-std"
import {AudioData} from "@opendaw/lib-dsp"
import {AudioFileBox, SoundfontFileBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton, SampleLoaderState, SampleMetaData} from "@opendaw/studio-adapters"

// a project can use files that are gone from this device or never came with it
const files = vi.hoisted(() => new Map<string, Uint8Array>())

vi.mock("../Workers", () => ({
    Workers: {
        Opfs: {
            exists: async (path: string) => files.has(path),
            read: async (path: string) => {
                const bytes = files.get(path)
                if (bytes === undefined) {throw new DOMException(`${path} not found`, "NotFoundError")}
                return bytes
            },
            write: async (path: string, bytes: Uint8Array) => {files.set(path, bytes.slice())}
        },
        Peak: {generateAsync: async () => new Uint8Array([9]).buffer}
    }
}))

import type {ProjectEnv} from "./ProjectEnv"
import {ProjectBundle} from "./ProjectBundle"
import {ProjectProfile} from "./ProjectProfile"
import {ProjectMeta} from "./ProjectMeta"

const Kick = UUID.generate()
const Vocal = UUID.generate()
const Piano = UUID.generate()
const failed: SampleLoaderState = {type: "error", reason: "held back"}
const loaded: SampleLoaderState = {type: "loaded"}
const meta: SampleMetaData = {name: "Kick", bpm: 0, duration: 0.01, sample_rate: 48000, origin: "import"}

const createLoader = (uuid: UUID.Bytes, state: SampleLoaderState, data: Option<AudioData>) => ({
    data, peaks: Option.None, meta: Option.wrap(meta), uuid, state, invalidate() {},
    subscribe: (observer: Observer<SampleLoaderState>) => {
        observer(state)
        return Terminable.Empty
    }
})

const encode = async (vocal: unknown): Promise<JSZip> => {
    const {Project} = await import("./Project")
    const env = {
        audioContext: undefined, audioWorklets: undefined,
        sampleManager: {
            getOrCreate: (uuid: UUID.Bytes) => UUID.equals(uuid, Kick)
                ? createLoader(uuid, loaded, Option.wrap(AudioData.create(48000, 480, 1))) : vocal,
            record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
        },
        soundfontManager: {getOrCreate: (uuid: UUID.Bytes) => createLoader(uuid, failed, Option.None)},
        sampleService: undefined, soundfontService: undefined
    } as unknown as ProjectEnv
    const project = Project.fromSkeleton(env, ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false}))
    const {boxGraph} = project
    // boxes without an owner are enough for the bundle, which collects every file box of the graph
    vi.spyOn(boxGraph, "boxes").mockReturnValue([
        ...boxGraph.boxes(),
        ...(() => {
            boxGraph.beginTransaction()
            const boxes = [
                AudioFileBox.create(boxGraph, Kick, box => box.fileName.setValue("Kick 04")),
                AudioFileBox.create(boxGraph, Vocal, box => box.fileName.setValue("Vocal loop")),
                SoundfontFileBox.create(boxGraph, Piano, box => box.fileName.setValue("Piano"))
            ]
            boxGraph.abortTransaction()
            return boxes
        })()
    ])
    const profile = new ProjectProfile(UUID.generate(), project, ProjectMeta.init(), Option.None)
    return JSZip.loadAsync(await ProjectBundle.encode(profile, () => {}))
}

const assetsOf = (zip: JSZip): ReadonlyArray<string> => Object.values(zip.files)
    .filter(({dir, name}) => !dir && /^(samples|soundfonts)/.test(name)).map(({name}) => name).sort()

describe("ProjectBundle with missing files", () => {
    afterEach(() => {
        files.clear()
        vi.restoreAllMocks()
    })

    it("names what is missing before packing, leaves it out when approved and keeps the rest", async () => {
        const approve = vi.spyOn(RuntimeNotifier, "approve").mockResolvedValue(true)
        const zip = await encode(createLoader(Vocal, failed, Option.None))
        const folder = `samples/${UUID.toString(Kick)}`
        expect(assetsOf(zip)).toEqual([`${folder}/audio.wav`, `${folder}/meta.json`, `${folder}/peaks.bin`])
        expect(zip.file(/^project/).length).toBe(1)
        expect(approve).toHaveBeenCalledTimes(1)
        expect(approve.mock.calls[0][0].message).toContain("Vocal loop, Piano")
    })

    it("packs nothing when it is cancelled", async () => {
        vi.spyOn(RuntimeNotifier, "approve").mockResolvedValue(false)
        const error: unknown = await encode(createLoader(Vocal, failed, Option.None)).catch((reason: unknown) => reason)
        expect(Errors.isAbort(error)).toBe(true)
    })

    it("waits for a sample that is still loading before it asks", async () => {
        const approve = vi.spyOn(RuntimeNotifier, "approve").mockResolvedValue(true)
        const notifier = new Notifier<SampleLoaderState>()
        const pending = {
            ...createLoader(Vocal, {type: "progress", progress: 0.0}, Option.None),
            subscribe: (observer: Observer<SampleLoaderState>) => {
                setTimeout(() => notifier.notify(failed), 20)
                return notifier.subscribe(observer)
            }
        }
        await encode(pending)
        expect(approve.mock.calls[0][0].message).toContain("Vocal loop")
    })

    it("still fails when a loaded sample cannot be read", async () => {
        vi.spyOn(RuntimeNotifier, "approve").mockResolvedValue(true)
        await expect(encode(createLoader(Vocal, loaded, Option.None))).rejects.toThrow("neither stored nor loaded")
    })
})
