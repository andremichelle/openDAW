// Murmel in the FULL engine: a note of a region sounds in its pitch, the drum plays it again and again, and it falls silent.
import {describe, expect, it} from "vitest"
import {asInstanceOf, int, UUID} from "@opendaw/lib-std"
import {Float32Field, Int32Field} from "@opendaw/lib-box"
import {AudioUnitBox, NoteEventBox, NoteEventCollectionBox, NoteRegionBox, TrackBox} from "@opendaw/studio-boxes"
import {PluginBoxes, PluginDevices, ProjectSkeleton, TrackType} from "@opendaw/studio-adapters"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"

const Rate = 48000
const Beat = 960

type Setup = { floats?: Readonly<Record<string, number>>, game?: int, seconds: number }

// a note of two beats (one second), then silence
const render = async ({floats, game = 0, seconds}: Setup): Promise<Float32Array> => {
    const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox, timelineBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    source.beginTransaction()
    timelineBox.loopArea.enabled.setValue(false)
    const unit = AudioUnitBox.create(source, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
        box.index.setValue(1)
    })
    const murmel = PluginDevices.createInstrument(source, "MurmelDeviceBox", UUID.generate(), box => box.host.refer(unit.input))
    Object.entries({soundA: 0.15, soundC: 0, release: 0.05, ...floats})
        .forEach(([path, value]) => asInstanceOf(PluginBoxes.fieldAt(murmel, path), Float32Field).setValue(value))
    asInstanceOf(PluginBoxes.fieldAt(murmel, "effect"), Int32Field).setValue(0)
    asInstanceOf(PluginBoxes.fieldAt(murmel, "game"), Int32Field).setValue(game)
    const track = TrackBox.create(source, UUID.generate(), box => {
        box.type.setValue(TrackType.Notes)
        box.enabled.setValue(true)
        box.index.setValue(0)
        box.target.refer(unit)
        box.tracks.refer(unit.tracks)
    })
    const events = NoteEventCollectionBox.create(source, UUID.generate())
    NoteEventBox.create(source, UUID.generate(), box => {
        box.events.refer(events.events)
        box.position.setValue(0)
        box.duration.setValue(Beat * 2)
        box.pitch.setValue(69)
        box.velocity.setValue(0.8)
    })
    NoteRegionBox.create(source, UUID.generate(), box => {
        box.regions.refer(track.regions)
        box.events.refer(events.owners)
        box.position.setValue(0)
        box.duration.setValue(Beat * 16)
        box.loopDuration.setValue(Beat * 16)
    })
    source.endTransaction()
    const {engine, memory} = await loadFullEngine()
    const sync = connectSyncToEngine(engine, memory, source)
    await sync.settle(); engine.bind(); await sync.settle()
    engine.set_metronome_enabled(0)
    const half = (engine.output_len() >>> 0) >>> 1
    engine.stop(); engine.play()
    const quanta = Math.ceil(seconds * Rate / half)
    const left = new Float32Array(quanta * half)
    for (let index = 0; index < quanta; index++) {
        engine.render()
        left.set(new Float32Array(memory.buffer, engine.output_ptr(), half), index * half)
    }
    return left
}

const energy = (samples: Float32Array): number => samples.reduce((sum, value) => sum + value * value, 0)

const at = (samples: Float32Array, frequency: number): number => {
    const [cosine, sine] = samples.reduce(([cosine, sine], value, index) => {
        const angle = Math.PI * 2 * frequency * index / Rate
        return [cosine + value * Math.cos(angle), sine + value * Math.sin(angle)]
    }, [0, 0])
    return Math.hypot(cosine, sine)
}

describe("Murmel", () => {
    it("plays a note in its pitch and ends", async () => {
        const samples = await render({seconds: 2})
        const sounding = samples.slice(Rate * 0.2, Rate * 0.9)
        expect(at(sounding, 440)).toBeGreaterThan(at(sounding, 415.3) * 20)
        expect(at(sounding, 440)).toBeGreaterThan(at(sounding, 466.16) * 20)
        expect(energy(samples.slice(Rate * 1.5))).toBeLessThan(1e-5)
    }, 60_000)

    it("lets the marble hit the drum while the note is held", async () => {
        const samples = await render({game: 1, floats: {gameA: 0.6, gameB: 0.7, gameC: 0.8, gameD: 0.3, soundD: 0.1}, seconds: 2})
        const sixteenths = Array.from({length: 8}, (_, index) => energy(samples.slice(index * Rate / 8, (index + 1) * Rate / 8)))
        expect(sixteenths.filter(value => value > 0.05).length).toBeGreaterThan(1)
        expect(energy(samples.slice(Rate * 1.6))).toBeLessThan(1e-4)
    }, 60_000)
})
