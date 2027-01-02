import {describe, expect, it, vi} from "vitest"
import {int, isDefined, Option, Selection, Terminable, UUID} from "@opendaw/lib-std"
import {PPQN, ppqn} from "@opendaw/lib-dsp"
import {
    AnyRegionBoxAdapter, AudioUnitGroups, InstrumentFactories, ProjectSkeleton, TrackBoxAdapter, TrackType
} from "@opendaw/studio-adapters"
import {
    AudioFileBox, AudioRegionBox, AudioUnitBox, NoteEventCollectionBox, NoteRegionBox, TrackBox, ValueEventCollectionBox,
    ValueRegionBox
} from "@opendaw/studio-boxes"
import {BoxGraph} from "@opendaw/lib-box"
import type {TracksManager} from "@/ui/timeline/tracks/audio-unit/TracksManager.ts"

// Issue 514: Ctrl copies, Ctrl+Shift mirrors, whatever the source's state. The copy used to compare the source's
// mirror state with Shift, so a source that already shared its events got the opposite of what was asked for.

if (!isDefined(Reflect.get(globalThis, "AudioWorkletNode"))) {
    Reflect.set(globalThis, "AudioWorkletNode", class {})
}

const SourcePosition: ppqn = 0
const SiblingPosition: ppqn = PPQN.Bar * 16
const Delta: ppqn = PPQN.Bar * 4

// Builds the source, and with `mirrored` a sibling further down the track sharing the source's events.
type Kind = Readonly<{
    name: string
    trackType: TrackType
    populate: (graph: BoxGraph, trackBox: TrackBox, mirrored: boolean) => void
}>

const positions = (mirrored: boolean): ReadonlyArray<ppqn> =>
    mirrored ? [SourcePosition, SiblingPosition] : [SourcePosition]

const Kinds: ReadonlyArray<Kind> = [{
    name: "note", trackType: TrackType.Notes, populate: (graph, trackBox, mirrored) => {
        const events = NoteEventCollectionBox.create(graph, UUID.generate())
        positions(mirrored).forEach(position => NoteRegionBox.create(graph, UUID.generate(), box => {
            box.position.setValue(position)
            box.duration.setValue(PPQN.Bar)
            box.loopDuration.setValue(PPQN.Bar)
            box.regions.refer(trackBox.regions)
            box.events.refer(events.owners)
        }))
    }
}, {
    name: "value", trackType: TrackType.Value, populate: (graph, trackBox, mirrored) => {
        const events = ValueEventCollectionBox.create(graph, UUID.generate())
        positions(mirrored).forEach(position => ValueRegionBox.create(graph, UUID.generate(), box => {
            box.position.setValue(position)
            box.duration.setValue(PPQN.Bar)
            box.loopDuration.setValue(PPQN.Bar)
            box.regions.refer(trackBox.regions)
            box.events.refer(events.owners)
        }))
    }
}, {
    name: "audio", trackType: TrackType.Audio, populate: (graph, trackBox, mirrored) => {
        const events = ValueEventCollectionBox.create(graph, UUID.generate())
        const file = AudioFileBox.create(graph, UUID.generate(), box => box.endInSeconds.setValue(60))
        positions(mirrored).forEach(position => AudioRegionBox.create(graph, UUID.generate(), box => {
            box.position.setValue(position)
            box.duration.setValue(PPQN.Bar)
            box.loopDuration.setValue(PPQN.Bar)
            box.regions.refer(trackBox.regions)
            box.file.refer(file)
            box.events.refer(events.owners)
        }))
    }
}]

const sampleManager = () => ({
    getOrCreate: (uuid: UUID.Bytes) => ({
        get data() {return Option.None}, get peaks() {return Option.None}, get uuid() {return uuid},
        get state() {return {type: "idle"} as const}, invalidate() {}, subscribe: () => Terminable.Empty
    }), record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
})

const createSelection = (): Selection<AnyRegionBoxAdapter> => {
    const selected: Array<AnyRegionBoxAdapter> = []
    const selection = {
        select: (...regions: Array<AnyRegionBoxAdapter>) => regions.forEach(region => {
            if (selected.includes(region)) {return}
            selected.push(region)
            region.onSelected()
        }),
        deselect: (...regions: Array<AnyRegionBoxAdapter>) => regions.forEach(region => {
            const index = selected.indexOf(region)
            if (index === -1) {return}
            selected.splice(index, 1)
            region.onDeselected()
        }),
        deselectAll: () => selection.deselect(...selected.slice()),
        isSelected: (region: AnyRegionBoxAdapter) => selected.includes(region),
        isEmpty: () => selected.length === 0,
        nonEmpty: () => selected.length > 0,
        count: () => selected.length,
        selected: () => selected,
        distance: () => [],
        subscribe: () => Terminable.Empty,
        catchupAndSubscribe: () => Terminable.Empty
    }
    return selection
}

const setup = async (kind: Kind, mirroredSource: boolean, numTracks: int = 1, instrument: boolean = false) => {
    const {Project, TimelineRange} = await import("@opendaw/studio-core")
    const {Snapping} = await import("@/ui/timeline/Snapping.ts")
    const {RegionMoveModifier} = await import("./RegionMoveModifier.ts")
    const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
    const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = skeleton
    boxGraph.beginTransaction()
    const trackBox = TrackBox.create(boxGraph, UUID.generate(), box => {
        box.type.setValue(kind.trackType)
        box.tracks.refer(primaryAudioUnitBox.tracks)
        box.target.refer(primaryAudioUnitBox)
    })
    kind.populate(boxGraph, trackBox, mirroredSource)
    boxGraph.endTransaction()
    const project = Project.fromSkeleton({
        audioContext: undefined, audioWorklets: undefined, sampleManager: sampleManager(),
        soundfontManager: undefined, sampleService: undefined, soundfontService: undefined
    } as unknown as Parameters<typeof Project.fromSkeleton>[0], skeleton)
    // the skeleton's unit is the output, which cannot be duplicated
    if (instrument) {
        project.editing.modify(() => {
            const unit = project.api.createAnyInstrument(InstrumentFactories.Neon).audioUnitBox
            trackBox.index.setValue(1)
            trackBox.tracks.refer(unit.tracks)
            trackBox.target.refer(unit)
        })
    }
    const track = project.boxAdapters.adapterFor(trackBox, TrackBoxAdapter)
    track.listIndex = 0
    const manager = {
        service: {project},
        numTracks: () => numTracks,
        globalToIndex: (clientY: number) => clientY,
        getByIndex: (index: int) => Option.wrap([track][index]).map(trackBoxAdapter => ({trackBoxAdapter}))
    } as unknown as TracksManager
    const source = track.regions.collection.asArray()
        .find(region => region.position === SourcePosition) as AnyRegionBoxAdapter
    const selection = createSelection()
    selection.select(source)
    const range = new TimelineRange({padding: 0})
    range.maxUnits = PPQN.fromSignature(64, 4)
    range.width = 65536
    range.showAll()
    const snapping = new Snapping(range)
    const element = {getBoundingClientRect: () => ({left: 0})} as unknown as Element
    const startDrag = (ctrlKey: boolean, shiftKey: boolean, delta: ppqn = Delta,
                       altKey: boolean = false, clientY: number = 0) => {
        const modifier = RegionMoveModifier.create(manager, selection, {
            element, snapping, pointerPulse: SourcePosition, pointerIndex: 0, reference: source
        }).unwrap("move")
        modifier.update({clientX: range.unitToX(SourcePosition + delta), clientY, altKey, ctrlKey, shiftKey})
        return modifier
    }
    return {project, track, source, selection, startDrag}
}

describe("Ctrl copies and Ctrl+Shift mirrors, whatever the source's state (514)", () => {
    const Sources = [false, true]
    const Shifts = [false, true]
    Kinds.forEach(kind => describe(kind.name, () => {
        Sources.forEach(mirroredSource => Shifts.forEach(shift => {
            const label = `${mirroredSource ? "mirrored" : "independent"} source, ${shift ? "Ctrl+Shift" : "Ctrl"}`
            it(`${label} ${shift ? "shares" : "does not share"} the events`, async () => {
                const {source, selection, startDrag} = await setup(kind, mirroredSource)
                const before = source.optCollection.unwrap("source events")
                startDrag(true, shift).approve()
                const [copy] = selection.selected()
                expect(copy).not.toBe(source)
                expect(copy.position).toBe(SourcePosition + Delta)
                expect(copy.optCollection.unwrap("copy events") === before).toBe(shift)
                expect(copy.isMirrowed).toBe(shift)
                expect(source.optCollection.unwrap("source events")).toBe(before)
                expect(source.isMirrowed).toBe(shift || mirroredSource)
            })
            it(`${label} previews the result`, async () => {
                const {source, startDrag} = await setup(kind, mirroredSource)
                const modifier = startDrag(true, shift)
                expect(modifier.selectedModifyStrategy().readMirror(source)).toBe(shift)
                expect(modifier.unselectedModifyStrategy().readMirror(source)).toBe(shift || mirroredSource)
                modifier.cancel()
            })
        }))
        Sources.forEach(mirroredSource => Shifts.forEach(shift => {
            it(`a plain move of a ${mirroredSource ? "mirrored" : "independent"} region keeps its state, shift ${shift}`, async () => {
                const {source, selection, startDrag} = await setup(kind, mirroredSource)
                const before = source.optCollection.unwrap("source events")
                const modifier = startDrag(false, shift)
                expect(modifier.selectedModifyStrategy().readMirror(source)).toBe(mirroredSource)
                modifier.approve()
                expect(selection.selected()).toEqual([source])
                expect(source.position).toBe(SourcePosition + Delta)
                expect(source.optCollection.unwrap("source events")).toBe(before)
                expect(source.isMirrowed).toBe(mirroredSource)
            })
        }))
    }))
    it("a second Ctrl+Shift copy from the original is linked to the first (the reported steps)", async () => {
        const {source, selection, startDrag} = await setup(Kinds[0], false)
        const events = source.optCollection.unwrap("events")
        startDrag(true, true).approve()
        const [first] = selection.selected()
        selection.deselectAll()
        selection.select(source)
        startDrag(true, true, Delta * 2).approve()
        const [second] = selection.selected()
        expect(second).not.toBe(first)
        expect(first.optCollection.unwrap("first events")).toBe(events)
        expect(second.optCollection.unwrap("second events")).toBe(events)
        expect(events.numOwners).toBe(3)
    })
})

describe("snapping and track lock", () => {
    const offset = Delta + 37
    it("Shift lands off the grid, without it and in a mirrored copy the region snaps", async () => {
        const free = await setup(Kinds[0], false)
        free.startDrag(false, true, offset).approve()
        expect(free.source.position).toBe(SourcePosition + offset)
        const snapped = await setup(Kinds[0], false)
        snapped.startDrag(false, false, offset).approve()
        expect(snapped.source.position).toBe(SourcePosition + Delta)
        const mirrored = await setup(Kinds[0], false)
        mirrored.startDrag(true, true, offset).approve()
        expect(mirrored.selection.selected()[0].position).toBe(SourcePosition + Delta)
    })
    it("Alt stays on the track", async () => {
        const {startDrag} = await setup(Kinds[0], false, 2)
        expect(startDrag(false, false, Delta, false, 1).deltaIndex).toBe(1)
        expect(startDrag(false, false, Delta, true, 1).deltaIndex).toBe(0)
    })
    it("dims the preview once the region moved", async () => {
        const {startDrag} = await setup(Kinds[0], false)
        expect(startDrag(false, false, 0).previewOpacity()).toBe(1.0)
        expect(startDrag(false, false).previewOpacity()).toBe(0.5)
    })
})

describe("dragging below the last track", () => {
    const below = {delta: Delta, clientY: 1}
    Kinds.filter(kind => kind.trackType !== TrackType.Value).forEach(kind => describe(kind.name, () => {
        const units = (project: Awaited<ReturnType<typeof setup>>["project"]) =>
            AudioUnitGroups.children(project.rootBox)
        it("moves the region onto a copy of its instrument at the end of the list", async () => {
            const {project, track, source, startDrag} = await setup(kind, true, 1, true)
            project.editing.modify(() => project.api.createAnyInstrument(InstrumentFactories.Neon))
            const count = units(project).length
            const modifier = startDrag(false, false, below.delta, false, below.clientY)
            expect(modifier.newTrack).toBe(true)
            expect(units(project).length).toBe(count)
            modifier.approve()
            expect(units(project).length).toBe(count + 1)
            const target = source.trackBoxAdapter.unwrap("track")
            expect(target.audioUnit).not.toBe(track.audioUnit)
            expect(target.regions.collection.asArray()).toEqual([source])
            expect(target.audioUnit.tracks.pointerHub.incoming().length).toBe(1)
            expect(units(project).at(-2)).toBe(target.audioUnit)
            expect(track.regions.collection.length()).toBe(1)
            expect(source.position).toBe(SourcePosition + Delta)
            expect(project.audioUnitSelection.selected()).toEqual([target.audioUnit])
            project.editing.undo()
            expect(units(project).length).toBe(count)
        })
        it("keeps the copy in the group of its source", async () => {
            const {project, track, source, startDrag} = await setup(kind, false, 1, true)
            const group = project.editing.modify(() => project.grouping.create([track.audioUnit]).unwrap()).unwrap()
            startDrag(false, false, below.delta, false, below.clientY).approve()
            const target = source.trackBoxAdapter.unwrap("track").audioUnit
            expect(target).not.toBe(track.audioUnit)
            expect(AudioUnitGroups.parent(target).unwrap()).toBe(group)
            expect(AudioUnitGroups.children(project.rootBox, group)).toEqual([track.audioUnit, target])
        })
        it("copies with Ctrl and leaves the source", async () => {
            const {track, source, selection, startDrag} = await setup(kind, false, 1, true)
            startDrag(true, false, below.delta, false, below.clientY).approve()
            const [copy] = selection.selected()
            expect(copy).not.toBe(source)
            expect(copy.trackBoxAdapter.unwrap("copy track").audioUnit).not.toBe(track.audioUnit)
            expect(source.trackBoxAdapter.unwrap("source track")).toBe(track)
        })
        it("rests at the source while the pointer is over another panel", async () => {
            const {project, track, source, startDrag} = await setup(kind, false, 1, true)
            const count = units(project).length
            const modifier = startDrag(false, false, below.delta, false, below.clientY)
            const notified = vi.fn()
            modifier.subscribe(notified)
            modifier.rest()
            modifier.rest()
            expect(notified).toHaveBeenCalledOnce()
            expect([modifier.newTrack, modifier.deltaIndex, modifier.deltaPosition]).toEqual([false, 0, 0])
            modifier.approve()
            expect(units(project).length).toBe(count)
            expect(source.trackBoxAdapter.unwrap("track")).toBe(track)
        })
        it("creates nothing when cancelled or held on its track with Alt", async () => {
            const {project, track, source, startDrag} = await setup(kind, false, 1, true)
            const count = units(project).length
            startDrag(false, false, below.delta, false, below.clientY).cancel()
            const held = startDrag(false, false, below.delta, true, below.clientY)
            expect(held.newTrack).toBe(false)
            held.approve()
            expect(units(project).length).toBe(count)
            expect(source.trackBoxAdapter.unwrap("track")).toBe(track)
        })
    }))
})
