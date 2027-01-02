import {describe, expect, it} from "vitest"
import {isDefined, Option, Terminable, UUID} from "@opendaw/lib-std"
import {PPQN, TimeBase} from "@opendaw/lib-dsp"
import {AudioRegionBoxAdapter, ProjectSkeleton, RegionEditing, TrackBoxAdapter, TrackType} from "@opendaw/studio-adapters"
import {AudioFileBox, AudioRegionBox, TrackBox, ValueEventBox, ValueEventCollectionBox} from "@opendaw/studio-boxes"
import type {ProjectEnv} from "@opendaw/studio-core"

// Issue #682: a seconds-based (not stretched) region spanning a tempo change must keep its end
// when its start is trimmed or it is split. 120 bpm for two bars, then 60 bpm: an 8 second
// region starting at bar 1 ends at bar 4 (4s + one 4s bar).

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

const {Bar} = PPQN

const setup = async () => {
    const {Project} = await import("@opendaw/studio-core")
    const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
    const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox, timelineBox}} = skeleton
    boxGraph.beginTransaction()
    timelineBox.bpm.setValue(120)
    timelineBox.tempoTrack.enabled.setValue(true)
    const tempoEvents = timelineBox.tempoTrack.events.targetVertex.unwrap("tempoEvents").box
    ValueEventBox.create(boxGraph, UUID.generate(), box => {
        box.position.setValue(0)
        box.value.setValue(120)
        box.interpolation.setValue(0)
        box.events.refer(tempoEvents.events)
    })
    ValueEventBox.create(boxGraph, UUID.generate(), box => {
        box.position.setValue(2 * Bar)
        box.value.setValue(60)
        box.events.refer(tempoEvents.events)
    })
    const track = TrackBox.create(boxGraph, UUID.generate(), box => {
        box.type.setValue(TrackType.Audio)
        box.tracks.refer(primaryAudioUnitBox.tracks)
        box.target.refer(primaryAudioUnitBox)
    })
    const file = AudioFileBox.create(boxGraph, UUID.generate(), box => box.endInSeconds.setValue(8))
    const events = ValueEventCollectionBox.create(boxGraph, UUID.generate())
    const box = AudioRegionBox.create(boxGraph, UUID.generate(), box => {
        box.timeBase.setValue(TimeBase.Seconds)
        box.position.setValue(0)
        box.duration.setValue(8)
        box.loopDuration.setValue(8)
        box.regions.refer(track.regions)
        box.file.refer(file)
        box.events.refer(events.owners)
    })
    boxGraph.endTransaction()
    const project = Project.fromSkeleton(createEnv(), skeleton)
    return {project, region: project.boxAdapters.adapterFor(box, AudioRegionBoxAdapter),
        track: project.boxAdapters.adapterFor(track, TrackBoxAdapter)}
}

describe("seconds region across a tempo change", () => {
    it("ends at bar 4 and keeps that end when the content start moves to bar 2", async () => {
        const {project, region} = await setup()
        expect(region.complete).toBeCloseTo(3 * Bar)
        project.editing.modify(() => region.moveContentStart(Bar))
        expect(region.position).toBe(Bar)
        expect(region.complete).toBeCloseTo(3 * Bar)
        project.terminate()
    })
    it("keeps the end and content offset when split at bar 2", async () => {
        const {project, region} = await setup()
        const right = project.editing.modify(() => RegionEditing.cut(region, Bar, false).unwrap()).unwrap()
        expect(region.position).toBe(0)
        expect(region.complete).toBeCloseTo(Bar)
        expect(right.position).toBe(Bar)
        expect(right.complete).toBeCloseTo(3 * Bar)
        expect(right.loopOffset).toBe(Bar)
        project.terminate()
    })
})
