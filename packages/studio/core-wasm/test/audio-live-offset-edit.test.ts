// Issue #656: a playing region or clip takes up an edited waveform offset, and a moved Signalsmith warp marker, at once.
// The sample plays 440 Hz for 1.4 s and 880 Hz after, so the pitch heard tells the place read.
import {describe, expect, it} from "vitest"
import {isDefined, UUID} from "@opendaw/lib-std"
import {AudioClipBox, AudioFileBox, AudioRegionBox, AudioSignalsmithBox, AudioUnitBox, TapeDeviceBox, TrackBox, ValueEventCollectionBox, WarpMarkerBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton, TrackType} from "@opendaw/studio-adapters"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"

const SAMPLE_RATE = 48_000
const FRAMES = SAMPLE_RATE * 8
const SWITCH_SECONDS = 1.4

const setup = async (content: "region" | "clip", signalsmith: boolean) => {
    const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    source.beginTransaction()
    const unit = AudioUnitBox.create(source, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
        box.index.setValue(1)
    })
    TapeDeviceBox.create(source, UUID.generate(), box => box.host.refer(unit.input))
    const track = TrackBox.create(source, UUID.generate(), box => {
        box.type.setValue(TrackType.Audio)
        box.enabled.setValue(true)
        box.target.refer(unit)
        box.tracks.refer(unit.tracks)
    })
    const file = AudioFileBox.create(source, UUID.generate(), box => {
        box.endInSeconds.setValue(8.0)
        box.fileName.setValue("synthetic")
    })
    const collection = ValueEventCollectionBox.create(source, UUID.generate())
    const box = content === "region"
        ? AudioRegionBox.create(source, UUID.generate(), box => {
            box.duration.setValue(15360)
            box.loopDuration.setValue(15360)
            box.regions.refer(track.regions)
            box.file.refer(file)
            box.events.refer(collection.owners)
        })
        : AudioClipBox.create(source, UUID.generate(), box => {
            box.duration.setValue(15360)
            box.clips.refer(track.clips)
            box.file.refer(file)
            box.events.refer(collection.owners)
        })
    const stretch = AudioSignalsmithBox.create(source, UUID.generate())
    const [, marker] = [[0, 0.0], [3840, 2.0], [15360, 8.0]].map(([position, seconds]) =>
        WarpMarkerBox.create(source, UUID.generate(), box => {
            box.owner.refer(stretch.warpMarkers)
            box.position.setValue(position)
            box.seconds.setValue(seconds)
        }))
    if (signalsmith) {box.playMode.refer(stretch)} else {stretch.delete()}
    source.endTransaction()
    const {engine, memory} = await loadFullEngine()
    const sync = connectSyncToEngine(engine, memory, source)
    await sync.settle()
    engine.bind()
    await sync.settle()
    engine.set_metronome_enabled(0)
    for (let handle = engine.sample_take_request(engine.input_reserve(16)); handle >= 0;
         handle = engine.sample_take_request(engine.input_reserve(16))) {
        const pointer = engine.sample_allocate(handle, FRAMES * Float32Array.BYTES_PER_ELEMENT)
        const frames = new Float32Array(memory.buffer, pointer, FRAMES)
        for (let frame = 0; frame < FRAMES; frame++) {
            const frequency = frame < SWITCH_SECONDS * SAMPLE_RATE ? 440 : 880
            frames[frame] = 0.5 * Math.sin((2 * Math.PI * frequency * frame) / SAMPLE_RATE)
        }
        engine.sample_set_ready(handle, FRAMES, 1, SAMPLE_RATE)
    }
    await sync.settle()
    if (content === "region") {
        engine.play()
    } else {
        new Uint8Array(memory.buffer, engine.input_reserve(16), 16).set(box.address.uuid)
        engine.schedule_clip_play()
    }
    const render = (seconds: number): ReadonlyArray<number> => {
        const samples: Array<number> = []
        for (let quantum = 0; quantum < Math.round(seconds * SAMPLE_RATE / 128); quantum++) {
            engine.render()
            samples.push(...new Float32Array(memory.buffer, engine.output_ptr(), 128))
        }
        return samples
    }
    const edit = async (change: () => void) => {
        source.beginTransaction()
        change()
        source.endTransaction()
        await sync.settle()
    }
    const addMarker = (position: number, seconds: number) => WarpMarkerBox.create(source, UUID.generate(), box => {
        box.owner.refer(stretch.warpMarkers)
        box.position.setValue(position)
        box.seconds.setValue(seconds)
    })
    return {box, marker, stretch, addMarker, render, edit, close: () => sync.close()}
}

const frequencyOf = (samples: ReadonlyArray<number>): number => {
    const crossings = samples.filter((sample, index) => index > 0 && samples[index - 1] < 0 && sample >= 0).length
    return crossings * SAMPLE_RATE / samples.length
}

describe("audio live offset edit (#656)", () => {
    for (const content of ["region", "clip"] as const) {
        for (const signalsmith of [false, true]) {
            it(`a playing ${content} ${signalsmith ? "with Signalsmith" : "without play mode"} follows its offset`, async () => {
                const {box, render, edit, close} = await setup(content, signalsmith)
                render(0.7)
                expect(frequencyOf(render(0.2))).toBeCloseTo(440, -1.5)
                await edit(() => box.waveformOffset.setValue(0.6))
                render(0.1)
                expect(frequencyOf(render(0.2))).toBeCloseTo(880, -1.5)
                close()
            }, 60_000)
        }
        it(`a playing ${content} with Signalsmith follows a moved warp marker`, async () => {
            const {marker, render, edit, close} = await setup(content, true)
            if (!isDefined(marker)) {return expect.unreachable()}
            render(0.7)
            expect(frequencyOf(render(0.2))).toBeCloseTo(440, -1.5)
            await edit(() => marker.seconds.setValue(3.6))
            render(0.1)
            expect(frequencyOf(render(0.2))).toBeCloseTo(880, -1.5)
            close()
        }, 60_000)
        it(`a playing ${content} with Signalsmith follows an added marker, its transpose and a removed play mode`, async () => {
            const {box, stretch, addMarker, render, edit, close} = await setup(content, true)
            render(0.7)
            expect(frequencyOf(render(0.2))).toBeCloseTo(440, -1.5)
            await edit(() => addMarker(1920, 2.4))
            render(0.1)
            expect(frequencyOf(render(0.2))).toBeCloseTo(880, -1.5)
            await edit(() => stretch.transpose.setValue(-12))
            render(0.2)
            expect(frequencyOf(render(0.2))).toBeCloseTo(440, -1.5)
            await edit(() => box.playMode.defer())
            render(0.1)
            expect(frequencyOf(render(0.2))).toBeCloseTo(880, -1.5)
            close()
        }, 60_000)
    }
})
