import {describe, expect, it, vi} from "vitest"
import {isDefined, Option, Terminable, UUID} from "@opendaw/lib-std"
import {TimeBase} from "@opendaw/lib-dsp"
import {AudioRegionBoxAdapter, ProjectSkeleton, TrackType} from "@opendaw/studio-adapters"
import {AudioFileBox, AudioRegionBox, TrackBox, ValueEventCollectionBox} from "@opendaw/studio-boxes"
import type {ProjectEnv} from "../ProjectEnv"

// live error 1448: Timestretch on several regions of one sample without transients wrote its transients once per region

vi.mock("../../Workers", () => ({Workers: {Transients: {detect: async () => [0.0, 0.5, 1.0]}}}))

if (!isDefined(Reflect.get(globalThis, "AudioWorkletNode"))) {
    Reflect.set(globalThis, "AudioWorkletNode", class {})
}

const env = {
    audioContext: undefined, audioWorklets: undefined, soundfontManager: undefined,
    sampleService: undefined, soundfontService: undefined,
    sampleManager: {
        getOrCreate: (uuid: UUID.Bytes) => ({
            get data() {return Option.None},
            get peaks() {return Option.None},
            get meta() {return Option.None},
            get uuid() {return uuid},
            get state() {return {type: "idle"} as const},
            invalidate() {},
            subscribe: () => Terminable.Empty
        }),
        record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
    }
} as unknown as ProjectEnv

const setup = async (count: number) => {
    const {Project} = await import("../Project")
    const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
    const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = skeleton
    boxGraph.beginTransaction()
    const trackBox = TrackBox.create(boxGraph, UUID.generate(), box => {
        box.type.setValue(TrackType.Audio)
        box.tracks.refer(primaryAudioUnitBox.tracks)
        box.target.refer(primaryAudioUnitBox)
    })
    const audioFileBox = AudioFileBox.create(boxGraph, UUID.generate(), box => {
        box.fileName.setValue("loop.wav")
        box.endInSeconds.setValue(2.0)
    })
    const regions = Array.from({length: count}, (_, index) => {
        const events = ValueEventCollectionBox.create(boxGraph, UUID.generate())
        return AudioRegionBox.create(boxGraph, UUID.generate(), box => {
            box.position.setValue(index * 2.0)
            box.duration.setValue(2.0)
            box.loopDuration.setValue(2.0)
            box.timeBase.setValue(TimeBase.Seconds)
            box.regions.refer(trackBox.regions)
            box.file.refer(audioFileBox)
            box.events.refer(events.owners)
        })
    })
    boxGraph.endTransaction()
    const project = Project.fromSkeleton(env, skeleton)
    const adapters = regions.map(box => project.boxAdapters.adapterFor(box, AudioRegionBoxAdapter))
    Object.defineProperty(adapters[0].file, "audioData", {get: () => Promise.resolve({})})
    return {project, adapters, audioFileBox}
}

describe("Timestretch writes the transients of a sample once", () => {
    it.each([1, 2, 3])("for %i selected regions of one sample", async count => {
        const {project, adapters, audioFileBox} = await setup(count)
        const {AudioContentModifier} = await import("./AudioContentModifier")
        project.editing.modify(await AudioContentModifier.toTimeStretch(adapters))
        expect(audioFileBox.transientMarkers.pointerHub.size()).toBe(3)
        expect(adapters[0].file.transients.asArray().map(marker => marker.position)).toEqual([0.0, 0.5, 1.0])
        project.terminate()
    })
})
