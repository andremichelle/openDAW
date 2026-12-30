import {describe, expect, it} from "vitest"
import {isDefined, Option, Terminable, UUID} from "@opendaw/lib-std"
import {AudioRegionBoxAdapter, ProjectSkeleton, RegionEditing, TrackType} from "@opendaw/studio-adapters"
import {AudioFileBox, AudioRegionBox, TrackBox, ValueEventCollectionBox} from "@opendaw/studio-boxes"
import {TimeBase} from "@opendaw/lib-dsp"
import type {ProjectEnv} from "@opendaw/studio-core"

if (!isDefined(Reflect.get(globalThis, "AudioWorkletNode"))) {
    Reflect.set(globalThis, "AudioWorkletNode", class {})
}

const createSampleManager = () => ({
    getOrCreate: (uuid: UUID.Bytes) => ({
        get data() {return Option.None},
        get peaks() {return Option.None},
        get uuid() {return uuid},
        get state() {return {type: "idle"} as const},
        invalidate() {},
        subscribe: () => Terminable.Empty
    }),
    record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
})

const createEnv = (): ProjectEnv => ({
    audioContext: undefined, audioWorklets: undefined, sampleManager: createSampleManager(),
    soundfontManager: undefined, sampleService: undefined, soundfontService: undefined
}) as unknown as ProjectEnv

const setup = async () => {
    const {Project} = await import("@opendaw/studio-core")
    const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
    const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = skeleton
    boxGraph.beginTransaction()
    const track = TrackBox.create(boxGraph, UUID.generate(), box => {
        box.type.setValue(TrackType.Audio)
        box.tracks.refer(primaryAudioUnitBox.tracks)
        box.target.refer(primaryAudioUnitBox)
    })
    const file = AudioFileBox.create(boxGraph, UUID.generate(), box => box.endInSeconds.setValue(10))
    const events = ValueEventCollectionBox.create(boxGraph, UUID.generate())
    const box = AudioRegionBox.create(boxGraph, UUID.generate(), box => {
        box.timeBase.setValue(TimeBase.Musical)
        box.duration.setValue(3840)
        box.loopDuration.setValue(3840)
        box.regions.refer(track.regions)
        box.file.refer(file)
        box.events.refer(events.owners)
    })
    boxGraph.endTransaction()
    const project = Project.fromSkeleton(createEnv(), skeleton)
    return {project, region: project.boxAdapters.adapterFor(box, AudioRegionBoxAdapter)}
}

describe("AudioRegionCut", () => {
    it("covers the region's own part of the file", async () => {
        const {project, region} = await setup()
        const {AudioRegionCut} = await import("./AudioRegionCut")
        const seconds = (pulse: number) => project.tempoMap.ppqnToSeconds(pulse) / 10
        const whole = AudioRegionCut.dataOf(region, project.tempoMap).unwrap("part")
        expect(whole.start).toBeCloseTo(0.0)
        expect(whole.end).toBeCloseTo(seconds(3840))
        const right = project.editing.modify(() => RegionEditing.cut(region, 1920, false).unwrap()).unwrap()
        const left = AudioRegionCut.dataOf(region, project.tempoMap).unwrap("part")
        expect(left.start).toBeCloseTo(0.0)
        expect(left.end).toBeCloseTo(seconds(1920))
        const cut = AudioRegionCut.dataOf(right as AudioRegionBoxAdapter, project.tempoMap).unwrap("part")
        expect(cut.start).toBeCloseTo(seconds(1920))
        expect(cut.end).toBeCloseTo(seconds(3840))
        project.terminate()
    })
    it("shifts with the waveform offset", async () => {
        const {project, region} = await setup()
        const {AudioRegionCut} = await import("./AudioRegionCut")
        project.editing.modify(() => region.waveformOffset.setValue(2.0))
        const window = AudioRegionCut.dataOf(region, project.tempoMap).unwrap("part")
        expect(window.start).toBeCloseTo(0.2)
        expect(window.end).toBeCloseTo(0.2 + project.tempoMap.ppqnToSeconds(3840) / 10)
        project.terminate()
    })
})
