import {afterEach, describe, expect, it} from "vitest"
import {isDefined, Option, Terminable, UUID} from "@opendaw/lib-std"
import {ppqn} from "@opendaw/lib-dsp"
import {AudioUnitBoxAdapter, ProjectSkeleton, TrackBoxAdapter, TrackType, ValueRegionBoxAdapter} from "@opendaw/studio-adapters"
import {TrackBox, ValueEventCollectionBox, ValueRegionBox} from "@opendaw/studio-boxes"
import {StudioPreferences} from "../../StudioPreferences"
import {RegionClipResolver} from "./RegionClipResolver"
import {RegionModifyStrategies, RegionModifyStrategy} from "./RegionModifyStrategies"
import type {ProjectEnv} from "../../project/ProjectEnv"

// "keep existing" moves an overlapping region to a track below, an automation lane has no such track: it used to
// land on the lane of another parameter or on a new note track, or stay stacked on its own lane

if (!isDefined(Reflect.get(globalThis, "AudioWorkletNode"))) {
    Reflect.set(globalThis, "AudioWorkletNode", class {})
}

const env = (): ProjectEnv => ({
    audioContext: undefined, audioWorklets: undefined, soundfontManager: undefined, sampleService: undefined,
    soundfontService: undefined,
    sampleManager: {
        getOrCreate: (uuid: UUID.Bytes) => ({
            get data() {return Option.None}, get peaks() {return Option.None}, get uuid() {return uuid},
            get state() {return {type: "idle"} as const}, invalidate() {}, subscribe: () => Terminable.Empty
        }), record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
    }
}) as unknown as ProjectEnv

const setup = async () => {
    const {Project} = await import("../../project/Project")
    const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
    const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = skeleton
    boxGraph.beginTransaction()
    const [volumeLane, panningLane] = [primaryAudioUnitBox.volume, primaryAudioUnitBox.panning]
        .map((field, index) => TrackBox.create(boxGraph, UUID.generate(), box => {
            box.type.setValue(TrackType.Value)
            box.index.setValue(index)
            box.tracks.refer(primaryAudioUnitBox.tracks)
            box.target.refer(field)
        }))
    boxGraph.endTransaction()
    const project = Project.fromSkeleton(env(), skeleton)
    const audioUnit = project.boxAdapters.adapterFor(primaryAudioUnitBox, AudioUnitBoxAdapter)
    const lane = project.boxAdapters.adapterFor(volumeLane, TrackBoxAdapter)
    const region = (position: ppqn, duration: ppqn): ValueRegionBoxAdapter =>
        project.boxAdapters.adapterFor(project.editing.modify(() => {
            const collection = ValueEventCollectionBox.create(boxGraph, UUID.generate())
            return ValueRegionBox.create(boxGraph, UUID.generate(), box => {
                box.position.setValue(position)
                box.duration.setValue(duration)
                box.loopDuration.setValue(duration)
                box.events.refer(collection.owners)
                box.regions.refer(volumeLane.regions)
            })
        }).unwrap("region"), ValueRegionBoxAdapter)
    const spans = (track: TrackBoxAdapter): ReadonlyArray<[ppqn, ppqn]> =>
        track.regions.collection.asArray().map(entry => [entry.position, entry.complete])
    StudioPreferences.settings.editing["overlapping-regions-behaviour"] = "keep-existing"
    return {project, audioUnit, lane, panning: project.boxAdapters.adapterFor(panningLane, TrackBoxAdapter), region, spans}
}

afterEach(() => StudioPreferences.settings.editing["overlapping-regions-behaviour"] = "clip")

describe("keep existing on an automation lane", () => {
    it("clips what a duplicate lands on", async () => {
        const {project, audioUnit, lane, panning, region, spans} = await setup()
        const first = region(0, 960)
        region(960, 960)
        project.editing.modify(() => {project.api.duplicateRegion(first)})
        RegionClipResolver.validateTrack(lane)
        expect(spans(lane)).toEqual([[0, 960], [960, 1920]])
        expect(spans(panning)).toEqual([])
        expect(audioUnit.tracks.values().length).toBe(2)
        project.terminate()
    })

    it("clips what a resized region grows over and keeps it on its lane", async () => {
        const {project, audioUnit, lane, panning, region, spans} = await setup()
        const first = region(0, 960)
        region(960, 960)
        first.onSelected()
        const grown: RegionModifyStrategy = {...RegionModifyStrategy.Identity, readComplete: () => 1440}
        const strategy: RegionModifyStrategies = {
            showOrigin: () => false,
            selectedModifyStrategy: () => grown,
            unselectedModifyStrategy: () => RegionModifyStrategy.Identity
        }
        project.overlapResolver.apply([lane], [first], strategy, 0, () => {first.box.duration.setValue(1440)})
        expect(spans(lane)).toEqual([[0, 1440], [1440, 1920]])
        expect(spans(panning)).toEqual([])
        expect(audioUnit.tracks.values().length).toBe(2)
        project.terminate()
    })
})
