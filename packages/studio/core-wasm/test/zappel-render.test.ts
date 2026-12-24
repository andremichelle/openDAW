// Zappel in the FULL engine: its steps play by themselves, the keys of a region reach the track of their zone, and it falls silent.
import {describe, expect, it} from "vitest"
import {asInstanceOf, int, isDefined, UUID} from "@opendaw/lib-std"
import {Float32Field, Int32Field} from "@opendaw/lib-box"
import {AudioUnitBox, NoteEventBox, NoteEventCollectionBox, NoteRegionBox, TrackBox} from "@opendaw/studio-boxes"
import {PluginBoxes, PluginDevices, ProjectSkeleton, TrackType} from "@opendaw/studio-adapters"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"

const Rate = 48000
const Beat = 960

type Setup = { steps?: Readonly<Record<int, int>>, key?: int, sound?: int, seconds: number }

const Bass = 4
const On = 1 | 7 << 8

const render = async ({steps, key, sound, seconds}: Setup): Promise<Float32Array> => {
    const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox, timelineBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    source.beginTransaction()
    timelineBox.loopArea.enabled.setValue(false)
    const unit = AudioUnitBox.create(source, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
        box.index.setValue(1)
    })
    const zappel = PluginDevices.createInstrument(source, "ZappelDeviceBox", UUID.generate(), box => box.host.refer(unit.input))
    const set = (path: string, value: int) => asInstanceOf(PluginBoxes.fieldAt(zappel, path), Int32Field).setValue(value)
    Object.entries(steps ?? {}).forEach(([index, word]) => set(`patterns.0.steps.${index}`, word))
    if (isDefined(sound)) {set("track5Sound", sound)}
    Array.from({length: 8}, (_, track) => ["Hall", "Echo", "Loose"].forEach(name =>
        asInstanceOf(PluginBoxes.fieldAt(zappel, `track${track + 1}${name}`), Float32Field).setValue(0)))
    const track = TrackBox.create(source, UUID.generate(), box => {
        box.type.setValue(TrackType.Notes)
        box.enabled.setValue(true)
        box.index.setValue(0)
        box.target.refer(unit)
        box.tracks.refer(unit.tracks)
    })
    const events = NoteEventCollectionBox.create(source, UUID.generate())
    if (isDefined(key)) {
        NoteEventBox.create(source, UUID.generate(), box => {
            box.events.refer(events.events)
            box.position.setValue(0)
            box.duration.setValue(Beat * 2)
            box.pitch.setValue(key)
            box.velocity.setValue(0.8)
        })
    }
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

describe("Zappel", () => {
    it("plays its steps in time and rests between them", async () => {
        const samples = await render({steps: {0: On, 8: On}, seconds: 2})
        const eighths = Array.from({length: 8}, (_, index) => energy(samples.slice(index * Rate / 4, index * Rate / 4 + Rate / 20)))
        expect(eighths[0]).toBeGreaterThan(1)
        expect(eighths[4]).toBeGreaterThan(1)
        expect(eighths[2]).toBeLessThan(eighths[0] / 50)
    }, 60_000)

    it("plays the keys of a region on the track of their zone", async () => {
        // A of the bass sounds an octave above its key
        const bass = await render({key: 33, sound: 2, seconds: 2})
        const sounding = bass.slice(Rate * 0.1, Rate * 0.9)
        expect(at(sounding, 110)).toBeGreaterThan(at(sounding, 116.54) * 5)
        const kick = await render({key: 8, seconds: 2})
        expect(energy(kick.slice(0, Rate / 10))).toBeGreaterThan(1)
        expect(energy(await render({key: 2, seconds: 0.5}))).toBe(0)
    }, 60_000)

    it("falls silent when nothing plays", async () => {
        const samples = await render({steps: {[Bass * 16]: 0}, seconds: 0.5})
        expect(energy(samples)).toBe(0)
    }, 60_000)
})
