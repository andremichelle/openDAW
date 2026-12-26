import {describe, expect, it, vi} from "vitest"
import {Option, Terminable, UUID} from "@opendaw/lib-std"
import {AudioUnitBoxAdapter, InstrumentFactories, ProjectSkeleton} from "@opendaw/studio-adapters"
import {AudioUnitBox, NoteEventCollectionBox, NoteRegionBox, TrackBox} from "@opendaw/studio-boxes"
import type {Project} from "@opendaw/studio-core"
import {TrackGrouping} from "./TrackGrouping"
import {TrackNavigation} from "./TrackNavigation"

vi.hoisted(() => {
    if (Reflect.get(globalThis, "AudioWorkletNode") === undefined) {Reflect.set(globalThis, "AudioWorkletNode", class {})}
})
const sampleManager = () => ({
    getOrCreate: (uuid: UUID.Bytes) => ({
        get data() {return Option.None}, get peaks() {return Option.None}, get uuid() {return uuid},
        get state() {return {type: "idle"} as const}, invalidate() {}, subscribe: () => Terminable.Empty
    }), record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
})
const setup = async () => {
    const {Project} = await import("@opendaw/studio-core")
    return Project.fromSkeleton({
        audioContext: undefined, audioWorklets: undefined, sampleManager: sampleManager(),
        soundfontManager: undefined, sampleService: undefined, soundfontService: undefined
    } as unknown as Parameters<typeof Project.fromSkeleton>[0],
    ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false}))
}

const createTracks = (project: Project, count: number) => project.editing.modify(() =>
    Array.from({length: count}, () => project.api.createAnyInstrument(InstrumentFactories.Neon))).unwrap("tracks")
const addRegion = (project: Project, trackBox: TrackBox, position: number): NoteRegionBox => project.editing.modify(() => {
    const collection = NoteEventCollectionBox.create(project.boxGraph, UUID.generate())
    return NoteRegionBox.create(project.boxGraph, UUID.generate(), box => {
        box.position.setValue(position)
        box.duration.setValue(960)
        box.loopDuration.setValue(960)
        box.regions.refer(trackBox.regions)
        box.events.refer(collection.owners)
    })
}).unwrap("region")
const visibleUnits = (project: Project): ReadonlyArray<AudioUnitBox> => {
    const units = project.audioUnitLayout.snapshot.visibleRows.map(({unit}) => unit)
    return units.filter(unit => !project.boxAdapters.adapterFor(unit, AudioUnitBoxAdapter).isOutput)
}

describe("TrackNavigation", () => {
    it("steps through the tracks as they are shown and stops at both ends", async () => {
        const project = await setup()
        createTracks(project, 3)
        const [a, b, c] = visibleUnits(project)
        TrackGrouping.selectTracks(project, [a])
        project.userEditingManager.audioUnit.edit(a.editing)
        expect(TrackNavigation.step(project, -1).isEmpty()).toBe(true)
        expect(TrackNavigation.step(project, 1).unwrap("b")).toBe(b)
        expect(project.audioUnitSelection.selected()).toEqual([b])
        expect(TrackGrouping.isTrackEdited(project, b)).toBe(true)
        expect(TrackNavigation.step(project, 1).unwrap("c")).toBe(c)
        expect(TrackNavigation.step(project, 1).isEmpty()).toBe(true)
        expect(TrackNavigation.step(project, -1).unwrap("b")).toBe(b)
        project.terminate()
    })
    it("continues from the closed group when the edited track is hidden in it", async () => {
        const project = await setup()
        createTracks(project, 3)
        const [first, second, last] = visibleUnits(project)
        TrackGrouping.selectTracks(project, [first, second])
        TrackGrouping.groupSelectedTracks(project)
        const [group] = project.audioUnitSelection.selected()
        project.userEditingManager.audioUnit.edit(second.editing)
        project.editing.modify(() => project.userEditingManager.viewStates.groupCollapsed(group).setValue(true))
        expect(visibleUnits(project)).toEqual([group, last])
        expect(TrackNavigation.step(project, 1).unwrap("last")).toBe(last)
        expect(TrackNavigation.step(project, -1).unwrap("group")).toBe(group)
        project.terminate()
    })
    it("finds the region under the position, else the nearest before, else the first", async () => {
        const project = await setup()
        const [{audioUnitBox, trackBox}] = createTracks(project, 1)
        const adapter = project.boxAdapters.adapterFor(audioUnitBox, AudioUnitBoxAdapter)
        const at = (position: number) => TrackNavigation.regionAt(adapter, position).mapOr(({box}) => box, null)
        expect(at(0)).toBeNull()
        const early = addRegion(project, trackBox, 1920)
        const late = addRegion(project, trackBox, 7680)
        expect(at(0)).toBe(early)
        expect(at(2000)).toBe(early)
        expect(at(5000)).toBe(early)
        expect(at(7680)).toBe(late)
        expect(at(90000)).toBe(late)
        project.terminate()
    })
    it("opens the region of the track in the editor, and keeps it for a track without regions", async () => {
        const project = await setup()
        const [filled, empty] = createTracks(project, 2)
        const region = addRegion(project, filled.trackBox, 0)
        TrackNavigation.editRegionAt(project, filled.audioUnitBox, 100)
        expect(project.userEditingManager.timeline.isEditing(region)).toBe(true)
        TrackNavigation.editRegionAt(project, empty.audioUnitBox, 100)
        expect(project.userEditingManager.timeline.isEditing(region)).toBe(true)
        project.terminate()
    })
})
