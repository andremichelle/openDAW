import {afterEach, describe, expect, it} from "vitest"
import {isDefined, Option, Terminable, UUID} from "@opendaw/lib-std"
import {AudioRegionBoxAdapter, ColorCodes, NoteRegionBoxAdapter, ProjectSkeleton, TrackType} from "@opendaw/studio-adapters"
import {AudioFileBox, TrackBox} from "@opendaw/studio-boxes"
import {StudioSettingsSchema} from "./StudioSettings"
import {RegionColorDefaults} from "./RegionColorDefaults"
import {AudioContentFactory} from "./project/audio/AudioContentFactory"
import type {ProjectEnv} from "./project/ProjectEnv"

if (!isDefined(Reflect.get(globalThis, "AudioWorkletNode"))) {
    Reflect.set(globalThis, "AudioWorkletNode", class {})
}
const sampleManager = () => ({
    getOrCreate: (uuid: UUID.Bytes) => ({
        get data() {return Option.None}, get peaks() {return Option.None}, get uuid() {return uuid},
        get state() {return {type: "idle"} as const}, invalidate() {}, subscribe: () => Terminable.Empty
    }), record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
})
const env = (): ProjectEnv => ({
    audioContext: undefined, audioWorklets: undefined, sampleManager: sampleManager(),
    soundfontManager: undefined, sampleService: undefined, soundfontService: undefined
}) as unknown as ProjectEnv

const buildProject = async () => {
    const {Project} = await import("./project/Project")
    const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
    const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = skeleton
    boxGraph.beginTransaction()
    const [notes, audio, value] = [TrackType.Notes, TrackType.Audio, TrackType.Value]
        .map((type, index) => TrackBox.create(boxGraph, UUID.generate(), box => {
            box.index.setValue(index)
            box.type.setValue(type)
            box.tracks.refer(primaryAudioUnitBox.tracks)
            box.target.refer(primaryAudioUnitBox)
        }))
    boxGraph.endTransaction()
    return {project: Project.fromSkeleton(env(), skeleton), notes, audio, value}
}

type Tracks = Awaited<ReturnType<typeof buildProject>>

const createRegions = ({project, notes, audio, value}: Tracks, position: number) => project.editing.modify(() => {
    const {boxGraph} = project
    const audioFileBox = AudioFileBox.create(boxGraph, UUID.generate(), box => box.endInSeconds.setValue(1.0))
    const sample = {uuid: UUID.toString(audioFileBox.address.uuid), name: "test", bpm: 0, duration: 1.0,
        sample_rate: 44100, origin: "import" as const}
    return {
        notes: project.api.createTrackRegion(notes, position, 960).unwrap(),
        value: project.api.createTrackRegion(value, position, 960).unwrap(),
        audio: AudioContentFactory.createNotStretchedRegion({boxGraph, targetTrack: audio, audioFileBox, sample, position}),
        noteClip: project.api.createNoteClip(notes, 0),
        valueClip: project.api.createValueClip(value, 0)
    }
}).unwrap()

afterEach(() => RegionColorDefaults.reset())

describe("RegionColorDefaults", () => {
    it("falls back to the track type colours when preferences have no entry", () => {
        const settings = StudioSettingsSchema.parse({})
        expect(settings["region-colors"]).toEqual({audio: 200, notes: 45, automation: 156})
        const partial = StudioSettingsSchema.parse({"region-colors": {audio: 8, notes: "bad"}})
        expect(partial["region-colors"]).toEqual({audio: 8, notes: 45, automation: 156})
        RegionColorDefaults.Types.forEach(type =>
            expect(RegionColorDefaults.forTrackType(type)).toBe(ColorCodes.forTrackType(type)))
    })
    it("new regions and clips use the factory colour of their track type", async () => {
        const tracks = await buildProject()
        const created = createRegions(tracks, 0)
        expect(created.notes.hue.getValue()).toBe(45)
        expect(created.audio.hue.getValue()).toBe(200)
        expect(created.value.hue.getValue()).toBe(156)
        expect(created.noteClip.hue.getValue()).toBe(45)
        expect(created.valueClip.hue.getValue()).toBe(156)
        tracks.project.terminate()
    })
    it("a set default colours new regions of that type only and leaves existing ones untouched", async () => {
        const tracks = await buildProject()
        const before = createRegions(tracks, 0)
        RegionColorDefaults.set(TrackType.Notes, 322)
        const after = createRegions(tracks, 1920)
        expect(after.notes.hue.getValue()).toBe(322)
        expect(after.noteClip.hue.getValue()).toBe(322)
        expect(after.audio.hue.getValue()).toBe(200)
        expect(after.value.hue.getValue()).toBe(156)
        expect(before.notes.hue.getValue()).toBe(45)
        expect(before.noteClip.hue.getValue()).toBe(45)
        RegionColorDefaults.reset()
        expect(RegionColorDefaults.forTrackType(TrackType.Notes)).toBe(45)
        expect(after.notes.hue.getValue()).toBe(322)
        tracks.project.terminate()
    })
    it("a colour picked for regions becomes the default of their track types", async () => {
        const tracks = await buildProject()
        const {project} = tracks
        const created = createRegions(tracks, 0)
        const notes = project.boxAdapters.adapterFor(created.notes, NoteRegionBoxAdapter)
        const audio = project.boxAdapters.adapterFor(created.audio, AudioRegionBoxAdapter)
        project.editing.modify(() => RegionColorDefaults.remember([notes], 322))
        expect(RegionColorDefaults.forTrackType(TrackType.Notes)).toBe(322)
        expect(RegionColorDefaults.forTrackType(TrackType.Audio)).toBe(200)
        expect(RegionColorDefaults.forTrackType(TrackType.Value)).toBe(156)
        project.editing.modify(() => RegionColorDefaults.remember([notes, audio], 60))
        expect(RegionColorDefaults.forTrackType(TrackType.Notes)).toBe(60)
        expect(RegionColorDefaults.forTrackType(TrackType.Audio)).toBe(60)
        expect(RegionColorDefaults.forTrackType(TrackType.Value)).toBe(156)
        expect(createRegions(tracks, 1920).value.hue.getValue()).toBe(156)
        project.terminate()
    })
    it("a track keeps its own picked colour while other tracks of its type take the last picked one", async () => {
        const {project, notes: first} = await buildProject()
        const {boxGraph, editing, api, primaryAudioUnitBox} = project
        const addNotesTrack = () => editing.modify(() => TrackBox.create(boxGraph, UUID.generate(), box => {
            box.index.setValue(3)
            box.type.setValue(TrackType.Notes)
            box.tracks.refer(primaryAudioUnitBox.tracks)
            box.target.refer(primaryAudioUnitBox)
        })).unwrap()
        const second = addNotesTrack()
        const draw = (track: TrackBox, position: number) =>
            editing.modify(() => api.createTrackRegion(track, position, 960).unwrap()).unwrap()
        const pick = (track: TrackBox, position: number, hue: number) => {
            const region = project.boxAdapters.adapterFor(draw(track, position), NoteRegionBoxAdapter)
            editing.modify(() => RegionColorDefaults.remember([region], hue))
        }
        pick(first, 0, 322)
        pick(second, 0, 8)
        expect(draw(first, 1920).hue.getValue()).toBe(322)
        expect(draw(second, 1920).hue.getValue()).toBe(8)
        expect(draw(addNotesTrack(), 0).hue.getValue()).toBe(8)
        expect(editing.modify(() => api.createNoteClip(first, 1)).unwrap().hue.getValue()).toBe(322)
        project.terminate()
    })
    it("clearing the tracks of a type lets them follow the type default again", async () => {
        const {project, notes, audio} = await buildProject()
        const {boxGraph, editing, api} = project
        const draw = (track: TrackBox, position: number) =>
            editing.modify(() => api.createTrackRegion(track, position, 960).unwrap()).unwrap()
        const picked = project.boxAdapters.adapterFor(draw(notes, 0), NoteRegionBoxAdapter)
        editing.modify(() => {
            picked.box.hue.setValue(322)
            RegionColorDefaults.remember([picked], 322)
            audio.regionHue.setValue(8)
        })
        RegionColorDefaults.set(TrackType.Notes, 60)
        expect(draw(notes, 1920).hue.getValue()).toBe(322)
        editing.modify(() => RegionColorDefaults.clearTracks(boxGraph, TrackType.Notes))
        expect(notes.regionHue.getValue()).toBe(-1)
        expect(audio.regionHue.getValue()).toBe(8)
        editing.undo()
        expect(notes.regionHue.getValue()).toBe(322)
        editing.redo()
        expect(draw(notes, 3840).hue.getValue()).toBe(60)
        expect(picked.hue).toBe(322)
        project.terminate()
    })
    it("an explicit hue still wins over the default", async () => {
        const {project, notes} = await buildProject()
        RegionColorDefaults.set(TrackType.Notes, 60)
        const region = project.editing.modify(() => project.api.createTrackRegion(notes, 0, 960, {hue: 8})).unwrap().unwrap()
        expect(region.hue.getValue()).toBe(8)
        project.terminate()
    })
})
