// Bernstein in the FULL engine: notes of a region sound in their pitch, every kind of filter opens, and it falls silent.
import {describe, expect, it} from "vitest"
import {asInstanceOf, int, UUID} from "@opendaw/lib-std"
import {Float32Field, Int32Field} from "@opendaw/lib-box"
import {AudioUnitBox, NoteEventBox, NoteEventCollectionBox, NoteRegionBox, TrackBox} from "@opendaw/studio-boxes"
import {PluginBoxes, PluginDevices, ProjectSkeleton, TrackType} from "@opendaw/studio-adapters"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"

const Rate = 48000
const Beat = 960

type Setup = { floats?: Readonly<Record<string, number>>, filter?: int, seconds: number }

// a note of two beats (one second), then silence
const render = async ({floats, filter = 0, seconds}: Setup): Promise<Float32Array> => {
    const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox, timelineBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    source.beginTransaction()
    timelineBox.loopArea.enabled.setValue(false)
    const unit = AudioUnitBox.create(source, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
        box.index.setValue(1)
    })
    const bernstein = PluginDevices.createInstrument(source, "BernsteinDeviceBox", UUID.generate(), box => box.host.refer(unit.input))
    Object.entries({chorus: 0, hall: 0, drift: 0, release: 0.05, ...floats})
        .forEach(([path, value]) => asInstanceOf(PluginBoxes.fieldAt(bernstein, path), Float32Field).setValue(value))
    asInstanceOf(PluginBoxes.fieldAt(bernstein, "filterModel"), Int32Field).setValue(filter)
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
const roughness = (samples: Float32Array): number =>
    samples.reduce((sum, value, index) => sum + (value - (samples[index - 1] ?? value)) ** 2, 0) / energy(samples)

const at = (samples: Float32Array, frequency: number): number => {
    const [cosine, sine] = samples.reduce(([cosine, sine], value, index) => {
        const angle = Math.PI * 2 * frequency * index / Rate
        return [cosine + value * Math.cos(angle), sine + value * Math.sin(angle)]
    }, [0, 0])
    return Math.hypot(cosine, sine)
}

describe("Bernstein", () => {
    it("plays a note in its pitch and ends", async () => {
        const samples = await render({floats: {shapeA: 0, levelB: 0, levelC: 0, cutoff: 15000}, seconds: 2})
        const sounding = samples.slice(Rate * 0.2, Rate * 0.9)
        expect(at(sounding, 440)).toBeGreaterThan(at(sounding, 415.3) * 20)
        expect(at(sounding, 440)).toBeGreaterThan(at(sounding, 466.16) * 20)
        expect(energy(samples.slice(Rate * 1.5))).toBeLessThan(1e-6)
    }, 60_000)

    it("gets brighter with the cutoff in every filter", async () => {
        const values = await Promise.all([0, 1, 2, 3].map(async filter => {
            const [dark, bright] = await Promise.all([200, 8000].map(cutoff => render({filter, floats: {cutoff, filterEnvelope: 0}, seconds: 0.4})))
            return roughness(bright) / roughness(dark)
        }))
        values.forEach(ratio => expect(ratio).toBeGreaterThan(3))
    }, 60_000)
})
