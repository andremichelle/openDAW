import {describe, expect, it} from "vitest"
import {int, isDefined, Option, Selection, Terminable, UUID} from "@opendaw/lib-std"
import {PPQN, ppqn} from "@opendaw/lib-dsp"
import {AnyRegionBoxAdapter, InstrumentFactories, ProjectSkeleton, TrackBoxAdapter, TrackType} from "@opendaw/studio-adapters"
import {
    AudioFileBox, AudioRegionBox, AudioUnitBox, NoteEventCollectionBox, NoteRegionBox, TrackBox, ValueEventCollectionBox,
    ValueRegionBox
} from "@opendaw/studio-boxes"
import {BoxGraph} from "@opendaw/lib-box"
import {AudioUnitType} from "@opendaw/studio-enums"
import type {TracksManager} from "@/ui/timeline/tracks/audio-unit/TracksManager.ts"

// Issue 514: Alt copies, Alt+Ctrl mirrors (it was Ctrl and Ctrl+Shift until Shift became the snap bypass and Ctrl the
// lock to the track), whatever the source's state. The copy used to compare the source's mirror state with the mirror key, so a source that already shared
// its events got the opposite of what was asked for.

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

const setup = async (kind: Kind, mirroredSource: boolean, instrument: boolean = false) => {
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
        numTracks: () => 1,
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
    const startDrag = (ctrlKey: boolean, altKey: boolean, delta: ppqn = Delta, shiftKey: boolean = false, clientY: number = 0) => {
        const modifier = RegionMoveModifier.create(manager, selection, {
            element, snapping, pointerPulse: SourcePosition, pointerIndex: 0, reference: source
        }).unwrap("move")
        modifier.update({clientX: range.unitToX(SourcePosition + delta), clientY, altKey, ctrlKey, shiftKey})
        return modifier
    }
    return {project, track, source, selection, startDrag}
}

describe("Alt copies and Alt+Ctrl mirrors, whatever the source's state (514)", () => {
    const Sources = [false, true]
    const Alts = [false, true]
    const Shifts = [false, true]
    Kinds.forEach(kind => describe(kind.name, () => {
        Sources.forEach(mirroredSource => Alts.forEach(alt => {
            const label = `${mirroredSource ? "mirrored" : "independent"} source, ${alt ? "Alt+Ctrl" : "Alt"}`
            it(`${label} ${alt ? "shares" : "does not share"} the events`, async () => {
                const {source, selection, startDrag} = await setup(kind, mirroredSource)
                const before = source.optCollection.unwrap("source events")
                startDrag(alt, true).approve()
                const [copy] = selection.selected()
                expect(copy).not.toBe(source)
                expect(copy.position).toBe(SourcePosition + Delta)
                expect(copy.optCollection.unwrap("copy events") === before).toBe(alt)
                expect(copy.isMirrowed).toBe(alt)
                expect(source.optCollection.unwrap("source events")).toBe(before)
                expect(source.isMirrowed).toBe(alt || mirroredSource)
            })
            it(`${label} previews the result`, async () => {
                const {source, startDrag} = await setup(kind, mirroredSource)
                const modifier = startDrag(alt, true)
                expect(modifier.selectedModifyStrategy().readMirror(source)).toBe(alt)
                expect(modifier.unselectedModifyStrategy().readMirror(source)).toBe(alt || mirroredSource)
                modifier.cancel()
            })
        }))
        Sources.forEach(mirroredSource => Shifts.forEach(shift => {
            it(`a plain move of a ${mirroredSource ? "mirrored" : "independent"} region keeps its state, shift ${shift}`, async () => {
                const {source, selection, startDrag} = await setup(kind, mirroredSource)
                const before = source.optCollection.unwrap("source events")
                const modifier = startDrag(false, false, Delta, shift)
                expect(modifier.selectedModifyStrategy().readMirror(source)).toBe(mirroredSource)
                modifier.approve()
                expect(selection.selected()).toEqual([source])
                expect(source.position).toBe(SourcePosition + Delta)
                expect(source.optCollection.unwrap("source events")).toBe(before)
                expect(source.isMirrowed).toBe(mirroredSource)
            })
        }))
    }))
    it("a second Alt+Ctrl copy from the original is linked to the first (the reported steps)", async () => {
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

// Below the last track (index 1 of 1) a drag targets a new track, which only exists once the drop lands: a copy of
// the region's instrument (like Duplicate AudioUnit) without its regions.
describe("dragging below the last track", () => {
    Kinds.filter(kind => kind.trackType !== TrackType.Value).forEach(kind => describe(kind.name, () => {
        const countTracks = (project: Awaited<ReturnType<typeof setup>>["project"], type: TrackType) =>
            project.boxGraph.boxes().filter(box => box instanceof TrackBox && box.type.getValue() === type).length
        const countUnits = (project: Awaited<ReturnType<typeof setup>>["project"]) =>
            project.boxGraph.boxes().filter(box => box instanceof AudioUnitBox).length
        it("previews a new track and moves the region onto a copy of its instrument on release", async () => {
            const {project, track, source, startDrag} = await setup(kind, false, true)
            // another instrument below, so a copy inserted after its original would not be the last
            project.editing.modify(() => project.api.createAnyInstrument(InstrumentFactories.Neon))
            const units = countUnits(project)
            const modifier = startDrag(false, false, Delta, false, 1)
            expect(modifier.newTrack).toBe(true)
            expect(countUnits(project)).toBe(units)
            modifier.approve()
            expect(countUnits(project)).toBe(units + 1)
            const target = source.trackBoxAdapter.unwrap("track")
            expect(target).not.toBe(track)
            expect(target.audioUnit).not.toBe(track.audioUnit)
            expect(target.regions.collection.asArray()).toEqual([source])
            const instruments = project.boxGraph.boxes().filter(box => box instanceof AudioUnitBox
                && box.type.getValue() !== AudioUnitType.Output)
            expect(Math.max(...instruments.map(unit => unit.index.getValue()))).toBe(target.audioUnit.index.getValue())
            expect(track.regions.collection.length()).toBe(0)
            expect(source.position).toBe(SourcePosition + Delta)
        })
        it("copies onto a copy of its instrument with Alt and leaves the source", async () => {
            const {project, track, source, selection, startDrag} = await setup(kind, false, true)
            const units = countUnits(project)
            startDrag(false, true, Delta, false, 1).approve()
            expect(countUnits(project)).toBe(units + 1)
            const [copy] = selection.selected()
            expect(copy).not.toBe(source)
            const target = copy.trackBoxAdapter.unwrap("copy track")
            expect(target.audioUnit).not.toBe(track.audioUnit)
            expect(target.regions.collection.asArray()).toEqual([copy])
            expect(source.trackBoxAdapter.unwrap("source track")).toBe(track)
        })
        it("creates nothing when cancelled", async () => {
            const {project, track, source, startDrag} = await setup(kind, false)
            const before = countTracks(project, kind.trackType)
            startDrag(false, false, Delta, false, 1).cancel()
            expect(countTracks(project, kind.trackType)).toBe(before)
            expect(source.trackBoxAdapter.unwrap("track")).toBe(track)
            expect(source.position).toBe(SourcePosition)
        })
        it("stays on its track while Ctrl is held", async () => {
            const {project, track, source, startDrag} = await setup(kind, false)
            const before = countTracks(project, kind.trackType)
            const modifier = startDrag(true, false, Delta, false, 1)
            expect(modifier.newTrack).toBe(false)
            expect(modifier.deltaIndex).toBe(0)
            modifier.approve()
            expect(countTracks(project, kind.trackType)).toBe(before)
            expect(source.trackBoxAdapter.unwrap("track")).toBe(track)
            expect(source.position).toBe(SourcePosition + Delta)
        })
    }))
})

describe("Shift drags without snapping", () => {
    it("lands off the grid with Shift and on it without", async () => {
        const offset = PPQN.Bar + 37
        const snapped = await setup(Kinds[0], false)
        snapped.startDrag(false, false, offset).approve()
        expect(snapped.source.position % PPQN.Bar).not.toBe(37)
        const free = await setup(Kinds[0], false)
        free.startDrag(false, false, offset, true).approve()
        expect(free.source.position).toBe(SourcePosition + offset)
    })
})
