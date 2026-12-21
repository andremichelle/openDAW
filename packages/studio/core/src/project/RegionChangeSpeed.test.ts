import {describe, expect, it} from "vitest"
import {asDefined, asInstanceOf, isDefined, Option, Terminable, UUID} from "@opendaw/lib-std"
import {ppqn, PPQN, TimeBase} from "@opendaw/lib-dsp"
import {
    AudioRegionBoxAdapter,
    NoteRegionBoxAdapter,
    ProjectSkeleton,
    RegionEditing,
    SampleMetaData,
    TrackBoxAdapter,
    TrackType,
    ValueRegionBoxAdapter
} from "@opendaw/studio-adapters"
import {
    AudioFileBox,
    AudioRegionBox,
    NoteEventBox,
    NoteEventCollectionBox,
    NoteRegionBox,
    TrackBox,
    ValueEventBox,
    ValueEventCollectionBox,
    ValueRegionBox,
    WarpMarkerBox
} from "@opendaw/studio-boxes"
import {AudioContentModifier} from "./audio/AudioContentModifier"
import type {ProjectEnv} from "./ProjectEnv"

// RegionEditing.changeSpeed plays a region faster or slower by scaling its timeline: a factor of 2 plays it twice
// as fast in half the length, 0.5 at half speed in twice the length. Notes keep their pitch; a stretched audio
// region scales its warp markers, so its play-mode decides whether the pitch follows.

if (!isDefined(Reflect.get(globalThis, "AudioWorkletNode"))) {
    Reflect.set(globalThis, "AudioWorkletNode", class {})
}

const {Bar, Quarter} = PPQN
const AUDIO_SECONDS = 2.0

const createEnv = (): ProjectEnv => ({
    audioContext: undefined, audioWorklets: undefined, soundfontManager: undefined,
    sampleService: undefined, soundfontService: undefined,
    sampleManager: {
        getOrCreate: (uuid: UUID.Bytes) => ({
            get data() {return Option.None},
            get peaks() {return Option.None},
            get meta() {
                return Option.wrap<SampleMetaData>({
                    name: "loop.wav", bpm: 120, duration: AUDIO_SECONDS, sample_rate: 48000, origin: "import"
                })
            },
            get uuid() {return uuid},
            get state() {return {type: "idle"} as const},
            invalidate() {},
            subscribe: () => Terminable.Empty
        }),
        record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
    }
}) as unknown as ProjectEnv

type Span = { position: ppqn, duration: ppqn, loopOffset: ppqn, loopDuration: ppqn }

const buildProject = async (type: TrackType, populate: (skeleton: ProjectSkeleton, trackBox: TrackBox) => void) => {
    const {Project} = await import("./Project")
    const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
    const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = skeleton
    boxGraph.beginTransaction()
    const trackBox = TrackBox.create(boxGraph, UUID.generate(), box => {
        box.type.setValue(type)
        box.tracks.refer(primaryAudioUnitBox.tracks)
        box.target.refer(type === TrackType.Value ? primaryAudioUnitBox.volume : primaryAudioUnitBox)
    })
    populate(skeleton, trackBox)
    boxGraph.endTransaction()
    const project = Project.fromSkeleton(createEnv(), skeleton)
    return {project, track: project.boxAdapters.adapterFor(trackBox, TrackBoxAdapter)}
}

// Two notes a beat apart in one collection, shared by every span.
const buildNoteRegions = async (spans: ReadonlyArray<Span>) => {
    const {project, track} = await buildProject(TrackType.Notes, ({boxGraph}, trackBox) => {
        const collection = NoteEventCollectionBox.create(boxGraph, UUID.generate())
        ;[0, Quarter].forEach((position, index) => NoteEventBox.create(boxGraph, UUID.generate(), box => {
            box.position.setValue(position)
            box.duration.setValue(Quarter / 2)
            box.pitch.setValue(60 + index)
            box.events.refer(collection.events)
        }))
        spans.forEach(({position, duration, loopOffset, loopDuration}) =>
            NoteRegionBox.create(boxGraph, UUID.generate(), box => {
                box.position.setValue(position)
                box.duration.setValue(duration)
                box.loopOffset.setValue(loopOffset)
                box.loopDuration.setValue(loopDuration)
                box.regions.refer(trackBox.regions)
                box.events.refer(collection.owners)
            }))
    })
    const regions = track.regions.collection.asArray().map(region => asInstanceOf(region, NoteRegionBoxAdapter))
    return {project, regions}
}

const buildAudioRegion = async () => {
    const {project, track} = await buildProject(TrackType.Audio, ({boxGraph}, trackBox) => {
        const file = AudioFileBox.create(boxGraph, UUID.generate(), box => {
            box.fileName.setValue("loop.wav")
            box.endInSeconds.setValue(AUDIO_SECONDS)
        })
        const events = ValueEventCollectionBox.create(boxGraph, UUID.generate())
        AudioRegionBox.create(boxGraph, UUID.generate(), box => {
            box.position.setValue(Bar)
            box.duration.setValue(AUDIO_SECONDS)
            box.loopDuration.setValue(AUDIO_SECONDS)
            box.timeBase.setValue(TimeBase.Seconds)
            box.regions.refer(trackBox.regions)
            box.file.refer(file)
            box.events.refer(events.owners)
        })
    })
    const region = asInstanceOf(track.regions.collection.asArray()[0], AudioRegionBoxAdapter)
    return {project, region}
}

const notesOf = (region: NoteRegionBoxAdapter) => region.optCollection.unwrap("notes").events.asArray()
    .map(({position, duration, pitch}) => ({position, duration, pitch}))
const spanOf = ({position, duration, loopOffset, loopDuration}: Span) => ({position, duration, loopOffset, loopDuration})
const markersOf = (region: AudioRegionBoxAdapter) => region.optWarpMarkers.unwrap("markers").asArray()
    .map(({position, seconds}) => ({position, seconds}))

describe("RegionEditing.changeSpeed on a note region", () => {
    const OneBar: Span = {position: Bar, duration: Bar, loopOffset: Quarter, loopDuration: Bar}

    it("at half speed doubles the notes, the length and the loop", async () => {
        const {project, regions: [region]} = await buildNoteRegions([OneBar])
        project.editing.modify(() => expect(RegionEditing.changeSpeed(region, 0.5)).toBe(true))
        expect(notesOf(region)).toEqual([
            {position: 0, duration: Quarter, pitch: 60},
            {position: 2 * Quarter, duration: Quarter, pitch: 61}
        ])
        expect(spanOf(region)).toEqual({position: Bar, duration: 2 * Bar, loopOffset: 2 * Quarter, loopDuration: 2 * Bar})
        project.terminate()
    })

    it("at double speed halves them, and half speed brings them back", async () => {
        const {project, regions: [region]} = await buildNoteRegions([OneBar])
        project.editing.modify(() => RegionEditing.changeSpeed(region, 2))
        expect(notesOf(region)).toEqual([
            {position: 0, duration: Quarter / 4, pitch: 60},
            {position: Quarter / 2, duration: Quarter / 4, pitch: 61}
        ])
        expect(spanOf(region)).toEqual({position: Bar, duration: Bar / 2, loopOffset: Quarter / 2, loopDuration: Bar / 2})
        project.editing.modify(() => RegionEditing.changeSpeed(region, 0.5))
        expect(notesOf(region)).toEqual([
            {position: 0, duration: Quarter / 2, pitch: 60},
            {position: Quarter, duration: Quarter / 2, pitch: 61}
        ])
        expect(spanOf(region)).toEqual(OneBar)
        project.terminate()
    })

    it("leaves the notes of a region sharing its collection where they were", async () => {
        const {project, regions: [left, right]} = await buildNoteRegions([
            {position: 0, duration: Bar, loopOffset: 0, loopDuration: Bar},
            {position: Bar, duration: Bar, loopOffset: 0, loopDuration: Bar}
        ])
        expect(left.isMirrowed).toBe(true)
        project.editing.modify(() => RegionEditing.changeSpeed(right, 0.5))
        expect(notesOf(left)).toEqual([
            {position: 0, duration: Quarter / 2, pitch: 60},
            {position: Quarter, duration: Quarter / 2, pitch: 61}
        ])
        expect(notesOf(right)).toEqual([
            {position: 0, duration: Quarter, pitch: 60},
            {position: 2 * Quarter, duration: Quarter, pitch: 61}
        ])
        expect(left.isMirrowed).toBe(false)
        project.terminate()
    })

    it("is undone in one step", async () => {
        const {project, regions: [region]} = await buildNoteRegions([OneBar])
        const before = {notes: notesOf(region), span: spanOf(region)}
        project.editing.modify(() => RegionEditing.changeSpeed(region, 2))
        project.editing.undo()
        expect({notes: notesOf(region), span: spanOf(region)}).toEqual(before)
        project.terminate()
    })
})

describe("RegionEditing.changeSpeed on an audio region", () => {
    it("scales the warp markers, the fades, the length and the loop of a stretched region", async () => {
        const {project, region} = await buildAudioRegion()
        project.editing.modify(await AudioContentModifier.toPitchStretch([region]))
        project.editing.modify(() => {
            region.fading.inField.setValue(Quarter)
            region.fading.outField.setValue(Quarter / 2)
        })
        const markers = markersOf(region)
        const {duration, loopDuration} = region
        expect(duration).toBe(Bar)
        project.editing.modify(() => expect(RegionEditing.changeSpeed(region, 2)).toBe(true))
        expect(markersOf(region)).toEqual(markers.map(({position, seconds}) => ({position: position / 2, seconds})))
        expect(region.duration).toBe(duration / 2)
        expect(region.loopDuration).toBe(loopDuration / 2)
        expect(region.fading.in).toBe(Quarter / 2)
        expect(region.fading.out).toBe(Quarter / 4)
        expect(region.position).toBe(Bar)
        project.terminate()
    })

    it("keeps the fades in proportion when the region gets shorter", async () => {
        const {project, region} = await buildAudioRegion()
        project.editing.modify(await AudioContentModifier.toPitchStretch([region]))
        project.editing.modify(() => {
            region.fading.inField.setValue(Bar / 2)
            region.fading.outField.setValue(Bar / 2)
        })
        project.editing.modify(() => RegionEditing.changeSpeed(region, 2))
        expect(region.fading.in).toBe(Bar / 4)
        expect(region.fading.out).toBe(Bar / 4)
        project.terminate()
    })

    // #642: rounding can land two markers on one position, the guard then rejects the whole edit
    it("is rejected whole when two markers would round onto one position", async () => {
        const {project, region} = await buildAudioRegion()
        project.editing.modify(await AudioContentModifier.toPitchStretch([region]))
        const markers = region.optWarpMarkers.unwrap("markers")
        project.editing.modify(() => {
            const [first] = markers.asArray()
            WarpMarkerBox.create(project.boxGraph, UUID.generate(), box => {
                box.owner.refer(asDefined(first.box.owner.targetVertex.unwrapOrNull(), "owner"))
                box.position.setValue(101)
                box.seconds.setValue(0.1)
            })
            WarpMarkerBox.create(project.boxGraph, UUID.generate(), box => {
                box.owner.refer(asDefined(first.box.owner.targetVertex.unwrapOrNull(), "owner"))
                box.position.setValue(102)
                box.seconds.setValue(0.11)
            })
        })
        const before = markersOf(region)
        const {duration, loopDuration} = region
        expect(() => project.editing.modify(() => RegionEditing.changeSpeed(region, 2))).toThrow(/same position 51/)
        expect(markersOf(region)).toEqual(before)
        expect(region.duration).toBe(duration)
        expect(region.loopDuration).toBe(loopDuration)
        expect(project.editing.canUndo()).toBe(true)
        expect(project.editing.undo()).toBe(true)
        expect(markersOf(region)).toHaveLength(before.length - 2)
        project.terminate()
    })

    it("passes a slow-down whose markers cross each other's old positions on the way", async () => {
        const {project, region} = await buildAudioRegion()
        project.editing.modify(await AudioContentModifier.toPitchStretch([region]))
        const owner = asDefined(region.optWarpMarkers.unwrap("markers").asArray()[0].box.owner.targetVertex.unwrapOrNull(), "owner")
        project.editing.modify(() => [Quarter, 2 * Quarter].forEach((position, index) =>
            WarpMarkerBox.create(project.boxGraph, UUID.generate(), box => {
                box.owner.refer(owner)
                box.position.setValue(position)
                box.seconds.setValue(0.25 * (index + 1))
            })))
        const before = markersOf(region)
        project.editing.modify(() => expect(RegionEditing.changeSpeed(region, 0.5)).toBe(true))
        expect(markersOf(region)).toEqual(before.map(({position, seconds}) => ({position: position * 2, seconds})))
        project.terminate()
    })

    it("refuses a region that is not stretched, and changes nothing", async () => {
        const {project, region} = await buildAudioRegion()
        expect(RegionEditing.canChangeSpeed(region)).toBe(false)
        project.editing.modify(() => expect(RegionEditing.changeSpeed(region, 2)).toBe(false))
        expect(region.duration).toBeCloseTo(Bar, 6)
        project.terminate()
    })
})

describe("RegionEditing.changeSpeed on a value region", () => {
    it("refuses it", async () => {
        const {project, track} = await buildProject(TrackType.Value, ({boxGraph}, trackBox) => {
            const collection = ValueEventCollectionBox.create(boxGraph, UUID.generate())
            ValueEventBox.create(boxGraph, UUID.generate(), box => box.events.refer(collection.events))
            ValueRegionBox.create(boxGraph, UUID.generate(), box => {
                box.duration.setValue(Bar)
                box.loopDuration.setValue(Bar)
                box.regions.refer(trackBox.regions)
                box.events.refer(collection.owners)
            })
        })
        const region = asInstanceOf(track.regions.collection.asArray()[0], ValueRegionBoxAdapter)
        expect(RegionEditing.canChangeSpeed(region)).toBe(false)
        project.editing.modify(() => expect(RegionEditing.changeSpeed(region, 2)).toBe(false))
        expect(region.duration).toBe(Bar)
        project.terminate()
    })
})
