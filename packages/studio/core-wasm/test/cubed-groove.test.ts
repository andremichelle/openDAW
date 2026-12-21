// Cubed's own pattern through a groove in the FULL engine. One high note per bar with silence between, so each
// onset is countable: an offset groove moves every onset by the offset, a zero offset plays exactly as no groove.
// The oscillator runs freely, so a moved note starts at another phase and only its onset can be compared.
import {describe, expect, it} from "vitest"
import {asInstanceOf, int, UUID} from "@opendaw/lib-std"
import {Interpolation} from "@opendaw/lib-dsp"
import {
    AudioUnitBox,
    GrooveOffsetBox,
    TrackBox,
    ValueEventBox,
    ValueEventCollectionBox,
    ValueRegionBox
} from "@opendaw/studio-boxes"
import {
    InterpolationFieldAdapter,
    PluginBoxes,
    ProjectSkeleton,
    TrackType,
    PluginDevices
} from "@opendaw/studio-adapters"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"
import {DeviceFields, Float32Field, Int32Field, PointerField} from "@opendaw/lib-box"

const SAMPLES_PER_PULSE = 25 // 48k, 120 bpm, 960 per quarter
const BAR = 3840
const GATE = 1 << 7

// pattern 0 stays empty, pattern 1 holds the note, the pattern index automated from 0 to 1 at `switchAt`
type Switch = { switchAt: int }

const render = async (offset: int | null, bars: int, automated?: Switch): Promise<Float32Array> => {
    const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox, timelineBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    source.beginTransaction()
    timelineBox.loopArea.enabled.setValue(false)
    const unit = AudioUnitBox.create(source, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
        box.index.setValue(1)
    })
    const cubed = PluginDevices.createInstrument(source, "CubedDeviceBox", UUID.generate(), box => {
        box.host.refer(unit.input)
        DeviceFields.typed(box, "decay", Float32Field).setValue(0.0)
        DeviceFields.typed(box, "cutoff", Float32Field).setValue(0.6)
    })
    const pattern = automated === undefined ? 0 : 1
    asInstanceOf(PluginBoxes.fieldAt(cubed, `patterns.${pattern}.length`), Int32Field).setValue(16)
    asInstanceOf(PluginBoxes.fieldAt(cubed, `patterns.${pattern}.steps.0`), Int32Field).setValue(72 | GATE)
    if (automated !== undefined) {
        const lane = TrackBox.create(source, UUID.generate(), box => {
            box.type.setValue(TrackType.Value)
            box.enabled.setValue(true)
            box.index.setValue(1)
            box.target.refer(DeviceFields.typed(cubed, "patternIndex", Int32Field))
            box.tracks.refer(unit.tracks)
        })
        const curve = ValueEventCollectionBox.create(source, UUID.generate())
        ;[[0, 0.0], [automated.switchAt, 1 / 15]].forEach(([position, value], order) =>
            ValueEventBox.create(source, UUID.generate(), box => {
                box.position.setValue(position)
                box.value.setValue(value)
                box.index.setValue(order)
                box.events.refer(curve.events)
                InterpolationFieldAdapter.write(box.interpolation, Interpolation.None)
            }))
        ValueRegionBox.create(source, UUID.generate(), box => {
            box.regions.refer(lane.regions)
            box.events.refer(curve.owners)
            box.position.setValue(0)
            box.duration.setValue(bars * BAR)
            box.loopDuration.setValue(bars * BAR)
        })
    }
    if (offset !== null) {
        const groove = GrooveOffsetBox.create(source, UUID.generate(), box => {
            box.collection.refer(rootBox.grooves)
            box.index.setValue(1)
            box.offset.setValue(offset)
        })
        DeviceFields.typed(cubed, "groove", PointerField).refer(groove)
    }
    source.endTransaction()
    const {engine, memory} = await loadFullEngine()
    const sync = connectSyncToEngine(engine, memory, source)
    await sync.settle(); engine.bind(); await sync.settle()
    engine.set_metronome_enabled(0)
    const half = (engine.output_len() >>> 0) >>> 1
    engine.stop(); engine.play()
    const quanta = Math.ceil(bars * BAR * SAMPLES_PER_PULSE / half)
    const left = new Float32Array(quanta * half)
    for (let index = 0; index < quanta; index++) {
        engine.render()
        left.set(new Float32Array(memory.buffer, engine.output_ptr(), half), index * half)
    }
    sync.close()
    return left
}

// the first loud sample after a quiet stretch
const onsets = (samples: Float32Array): ReadonlyArray<int> => {
    const found: Array<int> = []
    let quiet = 2000
    samples.forEach((value, index) => {
        if (Math.abs(value) < 0.002) {quiet++; return}
        if (quiet >= 2000) {found.push(index)}
        quiet = 0
    })
    return found
}

describe("Cubed through a groove", () => {
    it("moves every note of its pattern by an offset", async () => {
        const straight = onsets(await render(null, 4))
        expect(straight.length).toBe(4)
        // a bar later than the last, for a negative offset that pulls it in
        const notes = [...straight, straight[3] + BAR * SAMPLES_PER_PULSE]
        for (const offset of [-240, 120, 240, 480]) {
            const grooved = await render(offset, 4)
            const expected = notes.map(sample => sample + offset * SAMPLES_PER_PULSE)
                .filter(sample => sample >= 0 && sample < grooved.length)
            const actual = onsets(grooved)
            expect(actual.length, `offset ${offset}: ${actual}`).toBe(expected.length)
            // the first note of a render attacks a little differently, the groove moves notes by thousands of samples
            actual.forEach((sample, index) =>
                expect(Math.abs(sample - expected[index]), `offset ${offset}: onset ${index}`).toBeLessThanOrEqual(40))
        }
    }, 300000)
    it("plays the automated pattern from the step the groove pulls before the switch", async () => {
        for (const offset of [0, -240]) {
            const actual = onsets(await render(offset === 0 ? null : offset, 4, {switchAt: 2 * BAR}))
            expect(actual.length, `offset ${offset}: ${actual}`).toBeGreaterThanOrEqual(2)
            expect(Math.abs(actual[0] - (2 * BAR + offset) * SAMPLES_PER_PULSE), `offset ${offset}: ${actual}`)
                .toBeLessThanOrEqual(40)
        }
    }, 300000)
    it("plays exactly as before with a zero offset", async () => {
        const straight = await render(null, 2)
        const zero = await render(0, 2)
        expect(zero.every((value, index) => value === straight[index])).toBe(true)
    }, 300000)
})
