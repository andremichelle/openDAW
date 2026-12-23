import {describe, expect, it} from "vitest"
import {asDefined, isDefined, isNull, Option, Terminable, UUID} from "@opendaw/lib-std"
import {ppqn, PPQN, seconds, TimeBase} from "@opendaw/lib-dsp"
import {
    AudioClipBoxAdapter,
    AudioContentBoxAdapter,
    AudioRegionBoxAdapter,
    ProjectSkeleton,
    SampleMetaData,
    TrackType
} from "@opendaw/studio-adapters"
import {
    AudioClipBox,
    AudioFileBox,
    AudioRegionBox,
    TrackBox,
    TransientMarkerBox,
    ValueEventCollectionBox
} from "@opendaw/studio-boxes"
import {AudioContentModifier} from "./AudioContentModifier"
import {RegionClipResolver} from "../../ui/timeline/RegionClipResolver"
import type {ProjectEnv} from "../ProjectEnv"

// Converting a not-stretched region to a stretched play-mode used to seed the last warp marker from the
// REGION's length instead of the AUDIO's. The two are free to disagree: enlarge a region so it spans four
// bars and its audio still ends earlier (the waveform visibly stops), so the marker landed in the silence
// past the audio end and the content kept playing at 1:1 instead of warping onto the grid.

if (!isDefined(Reflect.get(globalThis, "AudioWorkletNode"))) {
    Reflect.set(globalThis, "AudioWorkletNode", class {})
}

const SAMPLE_BPM = 128.0
const PROJECT_BPM = 120.0
// Four bars at the sample's own tempo. At the project's 120 bpm those same seconds are shorter than four
// bars, which is exactly the case where region length and audio length part ways.
const AUDIO_SECONDS = 4.0 * 4.0 * 60.0 / SAMPLE_BPM
const FOUR_BARS = PPQN.Bar * 4

const createEnv = (meta: Option<SampleMetaData>): ProjectEnv => ({
    audioContext: undefined, audioWorklets: undefined, soundfontManager: undefined,
    sampleService: undefined, soundfontService: undefined,
    sampleManager: {
        getOrCreate: (uuid: UUID.Bytes) => ({
            get data() {return Option.None},
            get peaks() {return Option.None},
            get meta() {return meta},
            get uuid() {return uuid},
            get state() {return {type: "idle"} as const},
            invalidate() {},
            subscribe: () => Terminable.Empty
        }),
        record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
    }
}) as unknown as ProjectEnv

const setup = async (contentSeconds: number, meta: Option<SampleMetaData>, neighbours: ReadonlyArray<number> = [],
                     audioSeconds: number = AUDIO_SECONDS) => {
    const {Project} = await import("../Project")
    const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
    const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = skeleton
    boxGraph.beginTransaction()
    const trackBox = TrackBox.create(boxGraph, UUID.generate(), box => {
        box.type.setValue(TrackType.Audio)
        box.tracks.refer(primaryAudioUnitBox.tracks)
        box.target.refer(primaryAudioUnitBox)
    })
    const audioFileBox = AudioFileBox.create(boxGraph, UUID.generate(), box => {
        box.fileName.setValue("loop.wav")
        box.endInSeconds.setValue(audioSeconds)
    })
    const events = ValueEventCollectionBox.create(boxGraph, UUID.generate())
    const regionBox = AudioRegionBox.create(boxGraph, UUID.generate(), box => {
        box.position.setValue(0)
        box.duration.setValue(contentSeconds)
        box.loopDuration.setValue(contentSeconds)
        box.timeBase.setValue(TimeBase.Seconds)
        box.regions.refer(trackBox.regions)
        box.file.refer(audioFileBox)
        box.events.refer(events.owners)
    })
    // Musical neighbours further down the track, one bar each.
    neighbours.forEach(position => {
        const neighbourEvents = ValueEventCollectionBox.create(boxGraph, UUID.generate())
        AudioRegionBox.create(boxGraph, UUID.generate(), box => {
            box.position.setValue(position)
            box.duration.setValue(PPQN.Bar)
            box.loopDuration.setValue(PPQN.Bar)
            box.timeBase.setValue(TimeBase.Musical)
            box.regions.refer(trackBox.regions)
            box.file.refer(audioFileBox)
            box.events.refer(neighbourEvents.owners)
        })
    })
    boxGraph.endTransaction()
    const project = Project.fromSkeleton(createEnv(meta), skeleton)
    const adapter = project.boxAdapters.adapterFor(regionBox, AudioRegionBoxAdapter)
    return {project, adapter, track: adapter.trackBoxAdapter.unwrap("track")}
}

const sampleMeta = (bpm: number, origin: SampleMetaData["origin"] = "import",
                    duration: number = AUDIO_SECONDS): Option<SampleMetaData> => Option.wrap({
    name: "loop.wav", bpm, duration, sample_rate: 48000, origin
})

const lastMarker = (adapter: AudioRegionBoxAdapter) => asDefined(
    adapter.optWarpMarkers.unwrap("no warp markers").last(), "no last marker")

describe("converting to a stretched play-mode warps the AUDIO, not the region's own length", () => {
    it("maps the audio onto the musical span the user gave the region", async () => {
        // Four bars at the PROJECT tempo, which is longer than the audio: the enlarged case.
        const enlarged = 4.0 * 4.0 * 60.0 / PROJECT_BPM
        const {project, adapter} = await setup(enlarged, sampleMeta(SAMPLE_BPM))
        project.editing.modify(await AudioContentModifier.toPitchStretch([adapter]))
        const marker = lastMarker(adapter)
        expect(marker.seconds, "the last marker must point at the audio end, not into the silence after it")
            .toBeCloseTo(AUDIO_SECONDS, 6)
        expect(marker.position, "the span the user set must be preserved").toBe(FOUR_BARS)
        expect(adapter.duration).toBe(FOUR_BARS)
        project.terminate()
    })

    it("warps a region still covering its audio to the sample's own tempo", async () => {
        const {project, adapter} = await setup(AUDIO_SECONDS, sampleMeta(SAMPLE_BPM))
        project.editing.modify(await AudioContentModifier.toPitchStretch([adapter]))
        const marker = lastMarker(adapter)
        expect(marker.seconds).toBeCloseTo(AUDIO_SECONDS, 6)
        expect(marker.position, "the sample's own tempo makes it four bars").toBe(FOUR_BARS)
        expect(adapter.duration, "and the region is resized to match").toBe(FOUR_BARS)
        project.terminate()
    })

    it("returns to the grid after a stretched -> no-stretch -> stretched round trip", async () => {
        const {project, adapter} = await setup(AUDIO_SECONDS, sampleMeta(SAMPLE_BPM))
        project.editing.modify(await AudioContentModifier.toPitchStretch([adapter]))
        expect(adapter.duration, "four bars to begin with").toBe(FOUR_BARS)
        project.editing.modify(await AudioContentModifier.toNotStretched([adapter]))
        expect(adapter.box.duration.getValue(), "shrinks back to its length in seconds")
            .toBeCloseTo(AUDIO_SECONDS, 6)
        project.editing.modify(await AudioContentModifier.toPitchStretch([adapter]))
        expect(adapter.duration, "and back onto the grid at the sample's own tempo").toBe(FOUR_BARS)
        project.terminate()
    })

    // The mapping must not depend on the region and the audio lining up exactly. Anything that shortens the
    // audible part (here a waveform offset, i.e. content dragged inside the region) used to drop the whole
    // conversion back to the project-tempo reading, which is the very thing this is supposed to fix.
    it("uses the sample's tempo even when the region no longer matches its audio", async () => {
        const {project, adapter} = await setup(AUDIO_SECONDS, sampleMeta(SAMPLE_BPM))
        project.editing.modify(() => adapter.box.waveformOffset.setValue(1.0))
        project.editing.modify(await AudioContentModifier.toPitchStretch([adapter]))
        const marker = lastMarker(adapter)
        const remaining = AUDIO_SECONDS - 1.0
        expect(marker.seconds, "the end of the file, the hidden second lies before position 0")
            .toBeCloseTo(AUDIO_SECONDS, 6)
        expect(marker.position, "the remaining audio, measured at the sample's own tempo, off the grid stays exact")
            .toBeCloseTo(PPQN.secondsToPulses(remaining, SAMPLE_BPM), 0)
        project.terminate()
    })

    it("falls back to the region's span when the sample's tempo is unknown", async () => {
        const {project, adapter} = await setup(AUDIO_SECONDS, Option.None)
        project.editing.modify(await AudioContentModifier.toPitchStretch([adapter]))
        const marker = lastMarker(adapter)
        expect(marker.seconds).toBeCloseTo(AUDIO_SECONDS, 6)
        // AUDIO_SECONDS read at the project tempo, i.e. what the region already occupied.
        expect(marker.position).toBe(PPQN.secondsToPulses(AUDIO_SECONDS, PROJECT_BPM))
        project.terminate()
    })
})

// Live 1140. A seconds region may legally reach over its musical neighbours (validateTrack exempts it, and a
// tempo change alone can stretch it that far). Switching it to a stretched play-mode drops the exemption, so
// the conversion must never leave it reaching past the next region: nothing validates the track until some
// unrelated edit detonates it minutes later.
// Riffle, SDK 0.0.184: a 4.06 s take at 120 bpm was rounded to 32 sixteenths, so its last click played 60 ms early.
describe("converting to a stretched play-mode keeps lengths that are not on the sixteenth grid", () => {
    const TAKE_SECONDS = 4.06
    it("keeps a recording's exact length", async () => {
        const {project, adapter} = await setup(TAKE_SECONDS, sampleMeta(PROJECT_BPM, "recording", TAKE_SECONDS), [], TAKE_SECONDS)
        project.editing.modify(await AudioContentModifier.toSignalsmith([adapter]))
        const marker = lastMarker(adapter)
        expect(marker.seconds).toBeCloseTo(TAKE_SECONDS, 6)
        expect(marker.position).toBeCloseTo(PPQN.secondsToPulses(TAKE_SECONDS, PROJECT_BPM), 0)
        expect(adapter.duration).toBeCloseTo(PPQN.secondsToPulses(TAKE_SECONDS, PROJECT_BPM), 0)
        expect(adapter.duration, "the region ends exactly on its last warp marker").toBe(marker.position)
        project.terminate()
    })
    it("keeps an import that is clearly off the grid", async () => {
        const {project, adapter} = await setup(TAKE_SECONDS, sampleMeta(PROJECT_BPM, "import", TAKE_SECONDS), [], TAKE_SECONDS)
        project.editing.modify(await AudioContentModifier.toSignalsmith([adapter]))
        expect(lastMarker(adapter).position).toBeCloseTo(PPQN.secondsToPulses(TAKE_SECONDS, PROJECT_BPM), 0)
        project.terminate()
    })
    // 35 samples at 128 bpm are 1.5 pulses, within the tolerance of 1% of a sixteenth (2.4 pulses)
    const PADDED = AUDIO_SECONDS + 35 / 48000
    it("snaps an import that sits on the grid but for a few samples", async () => {
        const padded = PADDED
        const {project, adapter} = await setup(padded, sampleMeta(SAMPLE_BPM, "import", padded), [], padded)
        project.editing.modify(await AudioContentModifier.toSignalsmith([adapter]))
        expect(lastMarker(adapter).position).toBe(FOUR_BARS)
        expect(lastMarker(adapter).seconds).toBeCloseTo(padded, 5)
        project.terminate()
    })
    it("never snaps a recording, even a few samples off the grid", async () => {
        const padded = PADDED
        const {project, adapter} = await setup(padded, sampleMeta(SAMPLE_BPM, "recording", padded), [], padded)
        project.editing.modify(await AudioContentModifier.toSignalsmith([adapter]))
        expect(lastMarker(adapter).position).toBeCloseTo(PPQN.secondsToPulses(padded, SAMPLE_BPM), 0)
        expect(lastMarker(adapter).position).not.toBe(FOUR_BARS)
        project.terminate()
    })
})

describe("converting to a stretched play-mode never reaches into the next region", () => {
    it("clamps to the gap when the sample's tempo is unknown", async () => {
        const {project, adapter, track} = await setup(AUDIO_SECONDS, Option.None, [PPQN.Bar, PPQN.Bar * 2])
        expect(adapter.complete, "the seconds region legally covers both neighbours").toBeGreaterThan(PPQN.Bar * 3)
        RegionClipResolver.validateTrack(track)
        project.editing.modify(await AudioContentModifier.toPitchStretch([adapter]))
        expect(adapter.timeBase).toBe(TimeBase.Musical)
        expect(adapter.duration).toBe(PPQN.Bar)
        expect(() => RegionClipResolver.validateTrack(track)).not.toThrow()
        project.terminate()
    })

    it("clamps to the gap when the user resized the region", async () => {
        const enlarged = 4.0 * 4.0 * 60.0 / PROJECT_BPM
        const {project, adapter, track} = await setup(enlarged, sampleMeta(SAMPLE_BPM), [PPQN.Bar * 2])
        project.editing.modify(await AudioContentModifier.toSignalsmith([adapter]))
        expect(adapter.duration).toBe(PPQN.Bar * 2)
        expect(lastMarker(adapter).position, "the warp mapping is untouched by the clamp").toBe(FOUR_BARS)
        expect(() => RegionClipResolver.validateTrack(track)).not.toThrow()
        project.terminate()
    })

    it("clamps to the gap when the region takes the sample's own tempo", async () => {
        const {project, adapter, track} = await setup(AUDIO_SECONDS, sampleMeta(SAMPLE_BPM), [PPQN.Bar])
        project.editing.modify(await AudioContentModifier.toPitchStretch([adapter]))
        expect(adapter.duration).toBe(PPQN.Bar)
        expect(adapter.loopDuration).toBe(FOUR_BARS)
        expect(() => RegionClipResolver.validateTrack(track)).not.toThrow()
        project.terminate()
    })

    it("leaves a region with room untouched", async () => {
        const {project, adapter, track} = await setup(AUDIO_SECONDS, Option.None, [PPQN.Bar * 8])
        project.editing.modify(await AudioContentModifier.toPitchStretch([adapter]))
        expect(adapter.duration).toBeCloseTo(PPQN.secondsToPulses(AUDIO_SECONDS, PROJECT_BPM), 3)
        expect(() => RegionClipResolver.validateTrack(track)).not.toThrow()
        project.terminate()
    })
})

// Trimming a not-stretched region hides its start behind the waveform offset. Turning stretch on used to seed the
// markers from the region's start only, so the hidden seconds lay before the first marker: dragging the start back
// drew their waveform, and the engine, which plays nothing outside the markers, played silence.
describe("converting to a stretched play-mode keeps the audio hidden before the start", () => {
    // Four bars at 120 bpm, so one bar is two seconds.
    const FILE_SECONDS = 8.0
    const TEMPO = 120.0
    const {Bar} = PPQN
    const MODES = [
        ["pitch stretch", AudioContentModifier.toPitchStretch],
        ["time stretch", AudioContentModifier.toTimeStretch],
        ["Signalsmith", AudioContentModifier.toSignalsmith]
    ] as const

    // The file second the engine reads at a content position, NaN where it plays nothing.
    const playedSecond = (adapter: AudioContentBoxAdapter, position: ppqn): seconds => {
        const markers = adapter.optWarpMarkers.unwrap("no warp markers")
        const left = markers.lowerEqual(position)
        const right = markers.greaterEqual(position + 1)
        if (isNull(left) || isNull(right)) {return Number.NaN}
        const alpha = (position - left.position) / (right.position - left.position)
        return adapter.waveformOffset.getValue() + left.seconds + alpha * (right.seconds - left.seconds)
    }
    const markersOf = (adapter: AudioContentBoxAdapter) => adapter.optWarpMarkers.unwrap("no warp markers").asArray()
        .map(({position, seconds}) => [position, seconds])

    const setupFile = async (meta: Option<SampleMetaData>, neighbours: ReadonlyArray<number> = []) => {
        const result = await setup(FILE_SECONDS, meta, neighbours, FILE_SECONDS)
        const {project, adapter} = result
        // A file that knows its transients is not analysed again, which would need a worker.
        project.editing.modify(() => [0.0, 1.0, 3.0].forEach(position =>
            TransientMarkerBox.create(project.boxGraph, UUID.generate(), box => {
                box.owner.refer(adapter.file.box.transientMarkers)
                box.position.setValue(position)
            })))
        return result
    }
    const setupTrimmed = async (meta: Option<SampleMetaData> = sampleMeta(TEMPO, "import", FILE_SECONDS),
                                neighbours: ReadonlyArray<number> = []) => {
        const result = await setupFile(meta, neighbours)
        result.project.editing.modify(() => result.adapter.moveContentStart(Bar))
        return result
    }
    const setupOffset = async (offset: seconds, bpm: number = TEMPO) => {
        const result = await setupFile(sampleMeta(bpm, "import", FILE_SECONDS))
        result.project.editing.modify(() => {
            const {box} = result.adapter
            box.waveformOffset.setValue(offset)
            box.duration.setValue(FILE_SECONDS - offset)
            box.loopDuration.setValue(FILE_SECONDS - offset)
        })
        return result
    }
    const setupClip = async () => {
        const {project, adapter, track} = await setupFile(sampleMeta(TEMPO, "import", FILE_SECONDS))
        const clipBox = project.editing.modify(() => {
            const events = ValueEventCollectionBox.create(project.boxGraph, UUID.generate())
            return AudioClipBox.create(project.boxGraph, UUID.generate(), box => {
                box.duration.setValue(6.0)
                box.waveformOffset.setValue(2.0)
                box.timeBase.setValue(TimeBase.Seconds)
                box.clips.refer(track.box.clips)
                box.file.refer(adapter.file.box)
                box.events.refer(events.owners)
            })
        }).unwrap("clip")
        return {project, clip: project.boxAdapters.adapterFor(clipBox, AudioClipBoxAdapter)}
    }

    it.each(MODES)("dragging the start back plays the hidden bar after %s", async (_name, convert) => {
        const {project, adapter} = await setupTrimmed()
        expect(adapter.waveformOffset.getValue()).toBe(2.0)
        project.editing.modify(await convert([adapter]))
        expect(adapter.position).toBe(Bar)
        expect(adapter.duration).toBe(3 * Bar)
        expect(playedSecond(adapter, 0), "the region still starts at the same file second").toBeCloseTo(2.0, 6)
        expect(playedSecond(adapter, Bar)).toBeCloseTo(4.0, 6)
        expect(markersOf(adapter)).toEqual([[-Bar, 0.0], [3 * Bar, FILE_SECONDS]])
        expect(adapter.waveformOffset.getValue()).toBe(0.0)
        project.editing.modify(() => adapter.moveContentStart(-Bar))
        expect(adapter.position).toBe(0)
        expect(playedSecond(adapter, 0), "the hidden bar is back").toBeCloseTo(0.0, 6)
        expect(playedSecond(adapter, Bar)).toBeCloseTo(2.0, 6)
        project.terminate()
    })

    it("keeps start, length and hidden audio of a region through two stretch round trips", async () => {
        const {project, adapter} = await setupTrimmed()
        project.editing.modify(await AudioContentModifier.toSignalsmith([adapter]))
        for (let trip = 0; trip < 2; trip++) {
            project.editing.modify(await AudioContentModifier.toNotStretched([adapter]))
            expect(adapter.waveformOffset.getValue()).toBeCloseTo(2.0, 6)
            expect(adapter.box.duration.getValue(), "ends with its audio").toBeCloseTo(6.0, 6)
            expect(adapter.box.loopDuration.getValue()).toBeCloseTo(6.0, 6)
            project.editing.modify(await AudioContentModifier.toSignalsmith([adapter]))
            expect(adapter.duration).toBe(3 * Bar)
            expect(markersOf(adapter)).toEqual([[-Bar, 0.0], [3 * Bar, FILE_SECONDS]])
            expect(adapter.waveformOffset.getValue()).toBe(0.0)
        }
        project.terminate()
    })

    it("keeps start, length and hidden audio of a clip through two stretch round trips", async () => {
        const {project, clip} = await setupClip()
        project.editing.modify(await AudioContentModifier.toSignalsmith([clip]))
        for (let trip = 0; trip < 2; trip++) {
            project.editing.modify(await AudioContentModifier.toNotStretched([clip]))
            expect(clip.waveformOffset.getValue()).toBeCloseTo(2.0, 6)
            expect(clip.box.duration.getValue()).toBeCloseTo(6.0, 6)
            project.editing.modify(await AudioContentModifier.toSignalsmith([clip]))
            expect(clip.duration).toBe(3 * Bar)
            expect(markersOf(clip)).toEqual([[-Bar, 0.0], [3 * Bar, FILE_SECONDS]])
            expect(playedSecond(clip, 0)).toBeCloseTo(2.0, 6)
        }
        project.terminate()
    })

    it("ends a region trimmed while it was stretched with its audio", async () => {
        const {project, adapter} = await setupFile(sampleMeta(TEMPO, "import", FILE_SECONDS))
        project.editing.modify(await AudioContentModifier.toSignalsmith([adapter]))
        project.editing.modify(() => adapter.moveContentStart(Bar))
        project.editing.modify(await AudioContentModifier.toNotStretched([adapter]))
        expect(adapter.waveformOffset.getValue()).toBeCloseTo(2.0, 6)
        expect(adapter.box.duration.getValue()).toBeCloseTo(6.0, 6)
        project.terminate()
    })

    it("brings back the start a cut hid behind the loop offset", async () => {
        const {project, adapter} = await setupFile(sampleMeta(TEMPO, "import", FILE_SECONDS))
        project.editing.modify(await AudioContentModifier.toSignalsmith([adapter]))
        // What RegionEditing.cut leaves on the right of a cut at bar one.
        project.editing.modify(() => {
            adapter.position = Bar
            adapter.duration = 3 * Bar
            adapter.loopOffset = Bar
        })
        project.editing.modify(await AudioContentModifier.toNotStretched([adapter]))
        expect(adapter.waveformOffset.getValue()).toBeCloseTo(2.0, 6)
        project.editing.modify(await AudioContentModifier.toSignalsmith([adapter]))
        expect(playedSecond(adapter, adapter.loopOffset)).toBeCloseTo(2.0, 6)
        project.editing.modify(() => adapter.moveContentStart(-Bar))
        expect(playedSecond(adapter, 0)).toBeCloseTo(0.0, 6)
        project.terminate()
    })

    it("keeps a length for a region whose start was dragged past the end of its audio", async () => {
        const {project, adapter} = await setupFile(sampleMeta(TEMPO, "import", FILE_SECONDS))
        project.editing.modify(await AudioContentModifier.toSignalsmith([adapter]))
        project.editing.modify(() => {
            adapter.loopDuration = 8 * Bar
            adapter.duration = 8 * Bar
        })
        project.editing.modify(() => adapter.moveContentStart(5 * Bar))
        project.editing.modify(await AudioContentModifier.toNotStretched([adapter]))
        expect(adapter.box.duration.getValue()).toBeGreaterThan(0.0)
        expect(adapter.box.loopDuration.getValue()).toBeGreaterThan(0.0)
        project.terminate()
    })

    it("plays the same audio in every repeat of a looped region", async () => {
        const {project, adapter} = await setupTrimmed()
        // One second of content, from file second 2 to 3, repeated.
        project.editing.modify(() => adapter.box.loopDuration.setValue(1.0))
        project.editing.modify(await AudioContentModifier.toSignalsmith([adapter]))
        expect(adapter.loopDuration).toBe(Bar / 2)
        expect(adapter.duration).toBe(3 * Bar)
        expect(adapter.loopOffset).toBe(0)
        expect(playedSecond(adapter, 0)).toBeCloseTo(2.0, 6)
        expect(playedSecond(adapter, adapter.loopDuration)).toBeCloseTo(3.0, 6)
        project.terminate()
    })

    it("leaves a region without an offset as it was", async () => {
        const {project, adapter} = await setupOffset(0.0)
        project.editing.modify(await AudioContentModifier.toSignalsmith([adapter]))
        expect(markersOf(adapter)).toEqual([[0, 0.0], [4 * Bar, FILE_SECONDS]])
        expect(adapter.waveformOffset.getValue()).toBe(0.0)
        project.terminate()
    })

    it("leaves a negative offset as it was", async () => {
        const {project, adapter} = await setupOffset(-0.5)
        project.editing.modify(await AudioContentModifier.toSignalsmith([adapter]))
        expect(markersOf(adapter)[0]).toEqual([0, 0.0])
        expect(lastMarker(adapter).seconds).toBeCloseTo(FILE_SECONDS + 0.5, 6)
        expect(adapter.waveformOffset.getValue()).toBe(-0.5)
        project.terminate()
    })

    it.each([[110], [124], [140], [174]])(
        "starts at the very first frame after dragging a trimmed beat back at %i bpm", async (bpm) => {
            const audioSeconds = Math.round(16 * 60 / bpm * 48_000) / 48_000
            const {project, adapter} = await setup(audioSeconds, sampleMeta(bpm, "import", audioSeconds), [], audioSeconds)
            project.editing.modify(() => {project.timelineBox.bpm.setValue(bpm)})
            project.editing.modify(() => adapter.moveContentStart(PPQN.Quarter))
            project.editing.modify(await AudioContentModifier.toSignalsmith([adapter]))
            expect(adapter.waveformOffset.getValue()).toBe(0.0)
            project.editing.modify(() => adapter.moveContentStart(-PPQN.Quarter))
            expect(adapter.position).toBe(0)
            expect(markersOf(adapter)[0], "float rounding neither skips a pulse nor leaves a rest").toEqual([0, 0.0])
            project.terminate()
        })

    it.each([[0.0001, 120.0], [0.0003, 120.0], [1.2345678, 120.0], [0.7, 93.7], [2.0, 128.0], [5.4321, 174.3], [7.999, 61.0]])(
        "moves the start by half a pulse at most for an offset of %f s at %f bpm", async (offset, bpm) => {
            const {project, adapter} = await setupOffset(offset, bpm)
            project.editing.modify(await AudioContentModifier.toSignalsmith([adapter]))
            const [first, last] = adapter.optWarpMarkers.unwrap("markers").asArray()
            expect(first.seconds).toBe(0.0)
            expect(last.seconds).toBeCloseTo(FILE_SECONDS, 5)
            expect(last.position).toBe(adapter.duration)
            const pulse = (FILE_SECONDS - offset) / last.position
            expect(Math.abs(playedSecond(adapter, 0) - offset)).toBeLessThanOrEqual(pulse / 2 + 1e-6)
            for (let trip = 0; trip < 4; trip++) {
                project.editing.modify(await AudioContentModifier.toNotStretched([adapter]))
                project.editing.modify(await AudioContentModifier.toSignalsmith([adapter]))
            }
            expect(Math.abs(playedSecond(adapter, 0) - offset), "round trips do not add up").toBeLessThan(pulse)
            project.terminate()
        })

    it("keeps the hidden audio of a sample without a tempo", async () => {
        const {project, adapter} = await setupTrimmed(Option.None)
        project.editing.modify(await AudioContentModifier.toSignalsmith([adapter]))
        expect(adapter.duration).toBe(3 * Bar)
        expect(markersOf(adapter)).toEqual([[-Bar, 0.0], [3 * Bar, FILE_SECONDS]])
        project.terminate()
    })

    it("keeps the hidden audio when a neighbour limits the length", async () => {
        const {project, adapter, track} = await setupTrimmed(sampleMeta(240.0, "import", FILE_SECONDS), [3 * Bar])
        project.editing.modify(await AudioContentModifier.toSignalsmith([adapter]))
        expect(adapter.duration, "the gap up to the neighbour").toBe(2 * Bar)
        expect(playedSecond(adapter, 0)).toBeCloseTo(2.0, 6)
        expect(markersOf(adapter), "at 240 bpm a bar is one second").toEqual([[-2 * Bar, 0.0], [6 * Bar, FILE_SECONDS]])
        expect(() => RegionClipResolver.validateTrack(track)).not.toThrow()
        project.terminate()
    })

    it("restores markers and offset with one undo", async () => {
        const {project, adapter} = await setupTrimmed()
        project.editing.modify(await AudioContentModifier.toSignalsmith([adapter]))
        project.editing.undo()
        expect(adapter.isPlayModeNoStretch).toBe(true)
        expect(adapter.waveformOffset.getValue()).toBe(2.0)
        expect(adapter.box.duration.getValue()).toBeCloseTo(6.0, 6)
        project.editing.redo()
        expect(markersOf(adapter)).toEqual([[-Bar, 0.0], [3 * Bar, FILE_SECONDS]])
        expect(adapter.waveformOffset.getValue()).toBe(0.0)
        project.terminate()
    })
})
