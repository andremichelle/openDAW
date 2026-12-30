import {describe, expect, it, vi} from "vitest"
import {Option, Terminable, UUID} from "@opendaw/lib-std"
import {NoteEventBoxAdapter, NoteEventFeatures, ProjectSkeleton, TrackType} from "@opendaw/studio-adapters"
import {NoteEventBox, NoteEventCollectionBox, NoteRegionBox, TrackBox} from "@opendaw/studio-boxes"
import {NoteCutting} from "./NoteCutting"

vi.hoisted(() => {
    if (Reflect.get(globalThis, "AudioWorkletNode") === undefined) {Reflect.set(globalThis, "AudioWorkletNode", class {})}
})

const sampleManager = () => ({
    getOrCreate: (uuid: UUID.Bytes) => ({
        get data() {return Option.None}, get peaks() {return Option.None}, get uuid() {return uuid},
        get state() {return {type: "idle"} as const}, invalidate() {}, subscribe: () => Terminable.Empty
    }), record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
})

// Three stacked notes from 0 to 960
const setup = async () => {
    const {Project} = await import("@opendaw/studio-core")
    const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
    const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = skeleton
    boxGraph.beginTransaction()
    const trackBox = TrackBox.create(boxGraph, UUID.generate(), box => {
        box.type.setValue(TrackType.Notes)
        box.tracks.refer(primaryAudioUnitBox.tracks)
        box.target.refer(primaryAudioUnitBox)
    })
    const collection = NoteEventCollectionBox.create(boxGraph, UUID.generate())
    NoteRegionBox.create(boxGraph, UUID.generate(), box => {
        box.duration.setValue(3840)
        box.loopDuration.setValue(3840)
        box.regions.refer(trackBox.regions)
        box.events.refer(collection.owners)
    })
    const boxes = [60, 64, 67].map(pitch => NoteEventBox.create(boxGraph, UUID.generate(), box => {
        box.events.refer(collection.events)
        box.duration.setValue(960)
        box.pitch.setValue(pitch)
        box.velocity.setValue(0.5)
        box.cent.setValue(25)
    }))
    boxGraph.endTransaction()
    const project = Project.fromSkeleton({
        audioContext: undefined, audioWorklets: undefined, sampleManager: sampleManager(),
        soundfontManager: undefined, sampleService: undefined, soundfontService: undefined
    } as never, skeleton)
    const selection = project.selection.createFilteredSelection(box => box instanceof NoteEventBox, {
        fx: (adapter: NoteEventBoxAdapter) => adapter.box,
        fy: vertex => project.boxAdapters.adapterFor(vertex.box, NoteEventBoxAdapter)
    })
    const notes = boxes.map(box => project.boxAdapters.adapterFor(box, NoteEventBoxAdapter))
    const all = () => project.boxGraph.boxes().filter(box => box instanceof NoteEventBox)
            .map(box => project.boxAdapters.adapterFor(box, NoteEventBoxAdapter))
    const spans = (pitch: number) => all().filter(note => note.pitch === pitch)
        .map(({position, duration}) => [position, duration]).toSorted((a, b) => a[0] - b[0])
    return {project, selection, notes, all, spans}
}

describe("NoteCutting", () => {
    it("cuts one note into two that keep its settings, and selects both", async () => {
        const {project, selection, notes, all, spans} = await setup()
        expect(NoteCutting.cut(project.editing, selection, notes[0], 240)).toBe(true)
        expect(spans(60)).toEqual([[0, 240], [240, 720]])
        expect(spans(64)).toEqual([[0, 960]])
        const parts = all().filter(({pitch}) => pitch === 60)
        parts.forEach(({velocity, cent}) => expect([velocity, cent]).toEqual([0.5, 25]))
        expect(selection.selected().length).toBe(2)
        expect(parts.every(part => selection.isSelected(part))).toBe(true)
        project.terminate()
    })
    it("cuts every selected note in one undo step", async () => {
        const {project, selection, notes, spans} = await setup()
        project.editing.mark()
        selection.select(notes[0], notes[1])
        expect(NoteCutting.cut(project.editing, selection, notes[0], 480)).toBe(true)
        expect(spans(60)).toEqual([[0, 480], [480, 480]])
        expect(spans(64)).toEqual([[0, 480], [480, 480]])
        expect(spans(67)).toEqual([[0, 960]])
        project.editing.undo()
        expect([60, 64, 67].map(spans)).toEqual([[[0, 960]], [[0, 960]], [[0, 960]]])
        project.terminate()
    })
    it("cuts only the pressed note when another one is selected", async () => {
        const {project, selection, notes, spans} = await setup()
        selection.select(notes[1])
        NoteCutting.cut(project.editing, selection, notes[0], 480)
        expect(spans(60).length).toBe(2)
        expect(spans(64).length).toBe(1)
        project.terminate()
    })
    it("does nothing on the edges of a note or outside", async () => {
        const {project, selection, notes, spans} = await setup()
        for (const position of [-1, 0, 960, 1200]) {
            expect(NoteCutting.cut(project.editing, selection, notes[0], position)).toBe(false)
        }
        expect(spans(60)).toEqual([[0, 960]])
        project.terminate()
    })
    it("keeps the hits of a repeated note and cuts the one under the pointer", async () => {
        const {project, selection, notes, spans} = await setup()
        project.editing.modify(() => NoteEventFeatures.writePlayCount(notes[0].box, 4))
        NoteCutting.cut(project.editing, selection, notes[0], 360)
        expect(spans(60)).toEqual([[0, 240], [240, 120], [360, 120], [480, 240], [720, 240]])
        project.terminate()
    })
    it("leaves a note alone that competes with others in a Play One group", async () => {
        const {project, selection, notes, spans} = await setup()
        project.editing.modify(() => NoteEventFeatures.group([notes[0].box, notes[1].box], NoteEventFeatures.GroupMode.PlayOne))
        expect(NoteCutting.cut(project.editing, selection, notes[0], 480)).toBe(false)
        expect(spans(60)).toEqual([[0, 960]])
        project.editing.modify(() => NoteEventFeatures.group([notes[0].box, notes[1].box], NoteEventFeatures.GroupMode.PlayAll))
        expect(NoteCutting.cut(project.editing, selection, notes[0], 480)).toBe(true)
        expect(spans(60)).toEqual([[0, 480], [480, 480]])
        project.terminate()
    })
    it("keeps the chance of a cut note as one decision for both parts", async () => {
        const {project, selection, notes, all} = await setup()
        project.editing.modify(() => NoteEventFeatures.writeChance(notes[0].box, 50))
        NoteCutting.cut(project.editing, selection, notes[0], 480)
        const [first, second] = all().filter(({pitch}) => pitch === 60)
        expect(first.group.nonEmpty()).toBe(true)
        expect(first.group.unwrap("first")).toBe(second.group.unwrap("second"))
        project.terminate()
    })
})
