import {describe, expect, it, vi} from "vitest"
import {asInstanceOf, isDefined, Option, Terminable, UUID} from "@opendaw/lib-std"
import {AudioData} from "@opendaw/lib-dsp"
import {InstrumentFactories, NanoFields, ProjectSkeleton, Sample} from "@opendaw/studio-adapters"
import {AudioFileBox} from "@opendaw/studio-boxes"
import type {ProjectEnv} from "@opendaw/studio-core"
import type {StudioService} from "@/service/StudioService"
import type {SampleSelectStrategy} from "./SampleSelector"

if (!isDefined(Reflect.get(globalThis, "AudioWorkletNode"))) {
    Reflect.set(globalThis, "AudioWorkletNode", class {})
}

vi.mock("@/ui/recording/RecordSampleDialog", () => ({RecordSampleDialog: {}}))

const Frames = 1000

const setup = async () => {
    const {Project} = await import("@opendaw/studio-core")
    const {SampleSelector, SampleSelectStrategy} = await import("./SampleSelector")
    const audio = AudioData.create(1000, Frames, 1)
    audio.frames[0].forEach((_, index) => audio.frames[0][index] = index / Frames)
    const sampleManager = {
        getOrCreate: (uuid: UUID.Bytes) => ({
            data: Option.wrap(audio), peaks: Option.None, meta: Option.None, uuid, state: {type: "loaded"}, invalidate() {},
            acquire: () => Promise.resolve({data: audio, terminate() {}}), subscribe: () => Terminable.Empty
        }),
        record() {}, invalidate() {}, remove() {}, register: () => Terminable.Empty
    }
    const project = Project.fromSkeleton({sampleManager} as unknown as ProjectEnv,
        ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false}))
    const imported: Array<{ name: string, bytes: number }> = []
    const sampleService = {
        importFile: async ({name, arrayBuffer}: { name: string, arrayBuffer: ArrayBuffer }): Promise<Sample> => {
            imported.push({name, bytes: arrayBuffer.byteLength})
            return {uuid: UUID.toString(UUID.generate()), name, bpm: 0, duration: 0.1, sample_rate: 1000, origin: "import"}
        }
    }
    const service = {hasProfile: true, project, sampleService} as unknown as StudioService
    const {instrumentBox} = project.editing.modify(() => project.api.createInstrument(InstrumentFactories.Nano)).unwrap()
    const nano = NanoFields.of(NanoFields.asNano(instrumentBox).unwrap())
    // another device holds the region's file
    const file = project.editing.modify(() => {
        const {instrumentBox: holder} = project.api.createInstrument(InstrumentFactories.Nano)
        const created = AudioFileBox.create(project.boxGraph, UUID.generate(), box => {
            box.fileName.setValue("loop")
            box.endInSeconds.setValue(1.0)
        })
        NanoFields.of(NanoFields.asNano(holder).unwrap()).file.refer(created)
        return created
    }).unwrap()
    const nanoStrategy = SampleSelectStrategy.forDeviceFile(nano.file)
    const fileName = () => asInstanceOf(nano.file.targetVertex.unwrap().box, AudioFileBox).fileName.getValue()
    const range = () => [nano.sampleStart.getValue(), nano.sampleEnd.getValue()]
    const untrimmed: SampleSelectStrategy = {...nanoStrategy, trim: undefined}
    return {project, nano, file, imported, fileName, range, untrimmed,
        select: (strategy: SampleSelectStrategy) => new SampleSelector(service, strategy), nanoStrategy}
}

const other: Sample = {uuid: UUID.toString(UUID.generate()), name: "other", bpm: 0, duration: 5, sample_rate: 1000, origin: "import"}

describe("dropping a region's cut", () => {
    it("sets a Nano's start and end, and the next sample plays whole", async () => {
        const {file, imported, fileName, range, select, nanoStrategy} = await setup()
        const selector = select(nanoStrategy)
        selector.dropClip({file, start: 0.25, end: 0.5})
        expect(fileName()).toBe("loop")
        expect(range()).toEqual([0.25, 0.5])
        expect(imported).toHaveLength(0)
        selector.newSample(other)
        expect(fileName()).toBe("other")
        expect(range()).toEqual([0.0, 1.0])
    })
    it("keeps a Nano playing backwards", async () => {
        const {project, nano, file, range, select, nanoStrategy} = await setup()
        project.editing.modify(() => {
            nano.sampleStart.setValue(1.0)
            nano.sampleEnd.setValue(0.0)
        })
        const selector = select(nanoStrategy)
        selector.dropClip({file, start: 0.25, end: 0.5})
        expect(range()).toEqual([0.5, 0.25])
        selector.newSample(other)
        expect(range()).toEqual([1.0, 0.0])
    })
    it("gives a device without start and end the cut as a sample of its own", async () => {
        const {file, imported, fileName, select, untrimmed} = await setup()
        select(untrimmed).dropClip({file, start: 0.25, end: 0.5})
        await vi.waitFor(() => expect(fileName()).toBe("loop (cut)"))
        expect(imported).toHaveLength(1)
        expect(imported[0].bytes).toBeGreaterThanOrEqual(250 * 4)
        expect(imported[0].bytes).toBeLessThan(300 * 4)
    })
    it("uses the sample as it is when the region plays all of it", async () => {
        const {file, imported, fileName, select, untrimmed} = await setup()
        select(untrimmed).dropClip({file, start: 0.0, end: 1.0})
        await vi.waitFor(() => expect(fileName()).toBe("loop"))
        expect(imported).toHaveLength(0)
    })
    it("knows no trim for a pointer of another device", async () => {
        const {SampleSelectStrategy} = await import("./SampleSelector")
        const pointer = {box: {name: "ConvolverDeviceBox"}} as unknown as Parameters<typeof SampleSelectStrategy.forDeviceFile>[0]
        expect(SampleSelectStrategy.forDeviceFile(pointer).trim).toBeUndefined()
    })
})
