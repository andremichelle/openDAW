import {describe, expect, it} from "vitest"
import {UUID} from "@opendaw/lib-std"
import {
    AudioFileBox,
    AudioNoteBox,
    AudioRegionBox,
    AudioSignalsmithBox,
    AudioUnitBox,
    TapeDeviceBox,
    TrackBox,
    ValueEventCollectionBox,
    WarpMarkerBox
} from "@opendaw/studio-boxes"
import {ProjectSkeleton, TrackType} from "@opendaw/studio-adapters"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"

// An AudioNoteBox on a Signalsmith play-mode shifts the pitch of its own span of the source and nothing else.

const BAR = 3840
const RATE = 48000
const SOURCE_SECONDS = 4.0 // two bars at 120 bpm
const HERTZ = 440.0

const render = async (withNote: boolean): Promise<Float32Array> => {
    const skeleton = ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox}} = skeleton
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
        box.index.setValue(0)
        box.target.refer(unit)
        box.tracks.refer(unit.tracks)
    })
    const file = AudioFileBox.create(source, UUID.generate(), box => {
        box.startInSeconds.setValue(0)
        box.endInSeconds.setValue(SOURCE_SECONDS)
        box.fileName.setValue("sine")
    })
    const collection = ValueEventCollectionBox.create(source, UUID.generate())
    const region = AudioRegionBox.create(source, UUID.generate(), box => {
        box.position.setValue(0)
        box.duration.setValue(2 * BAR)
        box.loopDuration.setValue(2 * BAR)
        box.regions.refer(track.regions)
        box.file.refer(file)
        box.events.refer(collection.owners)
    })
    const signalsmith = AudioSignalsmithBox.create(source, UUID.generate())
    WarpMarkerBox.create(source, UUID.generate(), box => {
        box.owner.refer(signalsmith.warpMarkers)
        box.position.setValue(0)
        box.seconds.setValue(0)
    })
    WarpMarkerBox.create(source, UUID.generate(), box => {
        box.owner.refer(signalsmith.warpMarkers)
        box.position.setValue(2 * BAR)
        box.seconds.setValue(SOURCE_SECONDS)
    })
    if (withNote) {
        AudioNoteBox.create(source, UUID.generate(), box => {
            box.owner.refer(signalsmith.notes)
            box.position.setValue(1.0)
            box.duration.setValue(1.0)
            box.pitch.setValue(2.0)
        })
    }
    region.playMode.refer(signalsmith)
    source.endTransaction()
    const {engine, memory} = await loadFullEngine()
    const sync = connectSyncToEngine(engine, memory, source)
    await sync.settle()
    engine.bind()
    await sync.settle()
    engine.set_metronome_enabled(0)
    const sine = Float32Array.from({length: SOURCE_SECONDS * RATE}, (_, index) => 0.5 * Math.sin(2.0 * Math.PI * HERTZ * index / RATE))
    for (; ;) {
        const handle = engine.sample_take_request(engine.input_reserve(16))
        if (handle < 0) {break}
        const pointer = engine.sample_allocate(handle, sine.length * Float32Array.BYTES_PER_ELEMENT)
        new Float32Array(memory.buffer, pointer, sine.length).set(sine)
        engine.sample_set_ready(handle, sine.length, 1, RATE)
    }
    engine.stop()
    engine.play()
    const quanta = Math.ceil(3 * RATE / 128)
    const out = new Float32Array(quanta * 128)
    for (let quantum = 0; quantum < quanta; quantum++) {
        engine.render()
        out.set(new Float32Array(memory.buffer, engine.output_ptr(), 128), quantum * 128)
    }
    sync.close()
    return out
}

// frequency from rising zero crossings between two times
const hertzBetween = (out: Float32Array, fromSeconds: number, toSeconds: number): number => {
    let crossings = 0
    for (let index = fromSeconds * RATE + 1; index < toSeconds * RATE; index++) {
        if (out[index - 1] < 0.0 && out[index] >= 0.0) {crossings++}
    }
    return crossings / (toSeconds - fromSeconds)
}

describe("audio notes on a signalsmith region", () => {
    it("shifts the pitch inside the note only", async () => {
        const out = await render(true)
        expect(Math.abs(hertzBetween(out, 0.25, 0.75) - HERTZ)).toBeLessThan(5)
        expect(Math.abs(hertzBetween(out, 1.25, 1.75) - HERTZ * Math.pow(2.0, 2.0 / 12.0))).toBeLessThan(5)
        expect(Math.abs(hertzBetween(out, 2.25, 2.75) - HERTZ)).toBeLessThan(5)
    }, 120000)

    it("plays a region without notes at the source pitch", async () => {
        const out = await render(false)
        expect(Math.abs(hertzBetween(out, 1.25, 1.75) - HERTZ)).toBeLessThan(5)
    }, 120000)
})
