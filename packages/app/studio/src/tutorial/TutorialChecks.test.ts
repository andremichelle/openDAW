import {beforeAll, beforeEach, describe, expect, it, vi} from "vitest"
import {Option, Terminable, UUID} from "@opendaw/lib-std"
import {PPQN} from "@opendaw/lib-dsp"
import {NoteEventBox, NoteEventCollectionBox, NoteRegionBox} from "@opendaw/studio-boxes"
import {InstrumentFactories, ProjectSkeleton} from "@opendaw/studio-adapters"
import type {ProjectEnv} from "@opendaw/studio-core"
import {TutorialNote} from "./Tutorial"

// studio-core extends browser classes when it loads
const load = async () => {
    vi.stubGlobal("AudioWorkletNode", class {})
    const [{Project}, {TutorialChecks}] = await Promise.all([import("@opendaw/studio-core"), import("./TutorialChecks")])
    return {Project, TutorialChecks}
}

const createEnv = (): ProjectEnv => ({
    audioContext: undefined, audioWorklets: undefined,
    sampleManager: {
        getOrCreate: (uuid: UUID.Bytes) => ({
            get data() {return Option.None}, get peaks() {return Option.None}, get uuid() {return uuid},
            get state() {return {type: "idle"} as const}, invalidate() {}, subscribe: () => Terminable.Empty
        }),
        record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
    },
    soundfontManager: undefined, sampleService: undefined, soundfontService: undefined
}) as unknown as ProjectEnv

const chord: ReadonlyArray<TutorialNote> = [60, 63, 67].map(pitch => ({pitch, position: 480, duration: 240}))

const setup = ({Project}: Awaited<ReturnType<typeof load>>) => {
    const project = Project.fromSkeleton(createEnv(), ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false}))
    const {editing, boxGraph, api} = project
    const addSynth = () => editing.modify(() => api.createInstrument(InstrumentFactories.Vaporisateur)).unwrap()
    const addRegion = (synth: ReturnType<typeof addSynth>, position: number) => editing.modify(() =>
        api.createNoteRegion({trackBox: synth.trackBox, position, duration: PPQN.Bar})).unwrap()
    const draw = (region: NoteRegionBox, pitch: number, position: number = 480, duration: number = 240) => editing.modify(() =>
        NoteEventBox.create(boxGraph, UUID.generate(), box => {
            box.events.refer(region.events.targetVertex.unwrap("targetVertex").box.asBox(NoteEventCollectionBox).events)
            box.pitch.setValue(pitch)
            box.position.setValue(position)
            box.duration.setValue(duration)
        })).unwrap()
    return {project, editing, addSynth, addRegion, draw}
}

describe("TutorialChecks", () => {
    let modules: Awaited<ReturnType<typeof load>>
    let context: { current: ReturnType<typeof setup> }
    beforeAll(async () => {modules = await load()})
    beforeEach(() => {context = {current: setup(modules)}})

    it("finds the instrument by its kind, and not after undo", () => {
        const {project, editing, addSynth} = context.current
        const {instrumentUnits, isInstrument} = modules.TutorialChecks
        const find = () => instrumentUnits(project)
            .find(unit => isInstrument(unit, {type: "add-instrument", instrument: "Vaporisateur", as: "synth"}))
        expect(find()).toBeUndefined()
        editing.modify(() => project.api.createInstrument(InstrumentFactories.Nano))
        expect(find()).toBeUndefined()
        const {audioUnitBox} = addSynth()
        expect(find()).toBe(audioUnitBox)
        editing.undo()
        expect(find()).toBeUndefined()
        expect(audioUnitBox.isAttached()).toBe(false)
    })

    it("finds a region only at the bar asked for", () => {
        const {project, addSynth, addRegion} = context.current
        const {findRegion, barStart} = modules.TutorialChecks
        const {signatureTrack} = project.timelineBoxAdapter
        const synth = addSynth()
        const region = addRegion(synth, PPQN.Bar)
        expect(findRegion(synth.audioUnitBox, barStart(signatureTrack, 1)).isEmpty()).toBe(true)
        expect(findRegion(synth.audioUnitBox, barStart(signatureTrack, 2)).unwrap()).toBe(region)
    })

    it("counts bars in the time signature of the project", () => {
        const {project, editing} = context.current
        const {signatureTrack} = project.timelineBoxAdapter
        editing.modify(() => signatureTrack.changeSignature(3, 4))
        expect([1, 2, 3].map(bar => modules.TutorialChecks.barStart(signatureTrack, bar))).toEqual([0, 2880, 5760])
    })

    it("asks for the notes one after the other, in any order the user draws them", () => {
        const {addSynth, addRegion, draw} = context.current
        const region = addRegion(addSynth(), 0)
        const issue = () => modules.TutorialChecks.findIssue(region, chord, chord).unwrapOrNull()
        expect(issue()).toEqual({type: "missing", note: chord[0]})
        draw(region, 67)
        expect(issue()).toEqual({type: "missing", note: chord[0]})
        draw(region, 60)
        expect(issue()).toEqual({type: "missing", note: chord[1]})
        draw(region, 63)
        expect(issue()).toBeNull()
    })

    it("points at a wrong note, a doubled note and a wrong length", () => {
        const {editing, addSynth, addRegion, draw} = context.current
        const region = addRegion(addSynth(), 0)
        const issue = () => modules.TutorialChecks.findIssue(region, chord, chord).unwrapOrNull()
        const wrong = draw(region, 71)
        expect(issue()).toEqual({type: "extra", note: {pitch: 71, position: 480, duration: 240}})
        editing.modify(() => wrong.delete())
        const first = draw(region, 60, 480, 960)
        expect(issue()).toEqual({type: "length", note: chord[0], tooLong: true})
        editing.modify(() => first.duration.setValue(120))
        expect(issue()).toEqual({type: "length", note: chord[0], tooLong: false})
        editing.modify(() => first.duration.setValue(240))
        draw(region, 60)
        expect(issue()).toMatchObject({type: "extra", note: {pitch: 60}})
    })

    it("sends a note that is just beside its place there, unless the place is taken", () => {
        const {addSynth, addRegion, draw} = context.current
        const region = addRegion(addSynth(), 0)
        const issue = () => modules.TutorialChecks.findIssue(region, chord, chord).unwrapOrNull()
        draw(region, 60, 600)
        expect(issue()).toEqual({type: "misplaced", note: chord[0]})
        draw(region, 60)
        expect(issue()).toMatchObject({type: "extra", note: {position: 600}})
    })

    it("leaves the notes of a later step alone", () => {
        const {addSynth, addRegion, draw} = context.current
        const region = addRegion(addSynth(), 0)
        draw(region, 67)
        expect(modules.TutorialChecks.findIssue(region, [chord[0]], chord).unwrapOrNull()).toEqual({type: "missing", note: chord[0]})
        draw(region, 60)
        expect(modules.TutorialChecks.findIssue(region, [chord[0]], chord).isEmpty()).toBe(true)
    })
})
