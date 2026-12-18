// A Nano's `transpose`: the engine asks the host for the Nano's file shifted by that many cents and plays those
// frames, so the sample sounds at the new pitch for its own length (a Playfield pad is a Nano, so this is its
// transpose too). Runs the real load handshake (`drainResourceRequests`), the worker's `transposeAudio` and
// stretch_wasm.wasm.
import {afterAll, beforeAll, describe, expect, it, vi} from "vitest"
import * as path from "node:path"
import {readFileSync} from "node:fs"
import {UUID} from "@opendaw/lib-std"
import {DeviceFields, Float32Field, InstrumentDeviceSchemaBox, PointerField} from "@opendaw/lib-box"
import {AudioData} from "@opendaw/lib-dsp"
import {AudioFileBox, AudioUnitBox, NoteEventBox, NoteEventCollectionBox, NoteRegionBox, TrackBox} from "@opendaw/studio-boxes"
import {EngineToClient, PluginDevices, ProjectSkeleton, TrackType} from "@opendaw/studio-adapters"
import {transposeAudio} from "../../core-workers/src/transpose"
import {drainResourceRequests} from "../src/boot"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"

const RATE = 48000
const TONE_HZ = 220
const SAMPLE_SLOTS_LIVE = 13 // debug_probe

const tone = (seconds: number): AudioData => {
    const audio = AudioData.create(RATE, RATE * seconds, 1)
    audio.frames[0].forEach((_, frame, plane) => plane[frame] = 0.5 * Math.sin(2 * Math.PI * TONE_HZ * frame / RATE))
    return audio
}

const boot = async (seconds: number, semitones: number) => {
    const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    source.beginTransaction()
    const file = AudioFileBox.create(source, UUID.generate(), box => {
        box.startInSeconds.setValue(0.0)
        box.endInSeconds.setValue(seconds)
        box.fileName.setValue("synthetic")
    })
    const transpose = (box: InstrumentDeviceSchemaBox) => DeviceFields.typed(box, "transpose", Float32Field)
    const addNano = (index: number, semitones: number) => {
        const unit = AudioUnitBox.create(source, UUID.generate(), box => {
            box.collection.refer(rootBox.audioUnits)
            box.output.refer(primaryAudioBusBox.input)
            box.index.setValue(index)
        })
        const nano = PluginDevices.createInstrument(source, "NanoDeviceBox", UUID.generate(), box => {
            box.host.refer(unit.input)
            DeviceFields.typed(box, "file", PointerField).refer(file)
            DeviceFields.typed(box, "release", Float32Field).setValue(0.01)
        })
        transpose(nano).setValue(semitones)
        return {unit, nano}
    }
    const {unit, nano} = addNano(1, semitones)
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
        box.duration.setValue(200_000)
        box.pitch.setValue(60)
        box.velocity.setValue(1.0)
    })
    NoteRegionBox.create(source, UUID.generate(), box => {
        box.regions.refer(track.regions)
        box.events.refer(events.owners)
        box.position.setValue(0)
        box.duration.setValue(200_000)
        box.loopDuration.setValue(200_000)
    })
    source.endTransaction()
    const {engine, memory} = await loadFullEngine(RATE)
    const sync = connectSyncToEngine(engine, memory, source)
    const stored = tone(seconds)
    const requested: Array<number> = []
    const client = {
        fetchAudio: (_uuid: UUID.Bytes, cents: number): Promise<AudioData> => {
            requested.push(cents)
            return cents === 0 ? Promise.resolve(stored) : transposeAudio(stored, cents, "stretch_wasm.wasm")
        },
        log: (_message: string): void => {}
    } as unknown as EngineToClient
    const deliver = async (): Promise<void> => {
        const pending = new Set<Promise<unknown>>()
        const errors: Array<unknown> = []
        drainResourceRequests(engine, memory, client, pending, RATE, reason => errors.push(reason))
        await Promise.all([...pending])
        expect(errors).toEqual([])
    }
    const edit = async (procedure: () => void): Promise<void> => {
        source.beginTransaction()
        procedure()
        source.endTransaction()
        await sync.settle()
    }
    const half = (engine.output_len() >>> 0) >>> 1
    const render = (duration: number): Float32Array => {
        const quanta = Math.ceil(duration * RATE / half)
        const left = new Float32Array(quanta * half)
        for (let quantum = 0; quantum < quanta; quantum++) {
            engine.render()
            left.set(new Float32Array(memory.buffer, engine.output_ptr(), half), quantum * half)
        }
        return left
    }
    const liveSamples = (): number => {
        const pointer = engine.input_reserve(14 * 4)
        engine.debug_probe(pointer)
        return new Uint32Array(memory.buffer, pointer, 14)[SAMPLE_SLOTS_LIVE]
    }
    await sync.settle()
    engine.bind()
    await sync.settle()
    await deliver()
    engine.set_metronome_enabled(0)
    engine.stop()
    engine.play()
    const addOther = (semitones: number) => addNano(2, semitones)
    return {
        nano, transpose: transpose(nano), addOther, requested, deliver, edit, render, liveSamples,
        close: () => sync.close()
    }
}

const frequencyOf = (plane: Float32Array): number => {
    let crossings = 0
    for (let frame = 1; frame < plane.length; frame++) {
        if (plane[frame - 1] <= 0.0 && plane[frame] > 0.0) {crossings++}
    }
    return crossings * RATE / plane.length
}

const levelOf = (plane: Float32Array): number => Math.sqrt(plane.reduce((sum, value) => sum + value * value, 0.0) / plane.length)

const between = (plane: Float32Array, from: number, to: number): Float32Array => plane.subarray(from * RATE, to * RATE)

describe("nano transpose", () => {
    beforeAll(() => vi.stubGlobal("fetch", async () => new Response(
        readFileSync(path.resolve(__dirname, "../dist/wasm/stretch_wasm.wasm")))))
    afterAll(() => vi.unstubAllGlobals())

    it("plays the sample an octave up for its own length", async () => {
        const stored = await boot(1, 0)
        const storedLeft = stored.render(1.4)
        stored.close()
        const transposed = await boot(1, 12)
        const left = transposed.render(1.4)
        transposed.close()
        expect(stored.requested).toEqual([0])
        expect(transposed.requested.toSorted()).toEqual([0, 1200])
        expect(Math.abs(frequencyOf(between(storedLeft, 0.2, 0.8)) - TONE_HZ)).toBeLessThan(4)
        expect(Math.abs(frequencyOf(between(left, 0.2, 0.8)) - 2 * TONE_HZ)).toBeLessThan(4)
        expect(levelOf(between(left, 0.2, 0.8))).toBeCloseTo(levelOf(between(storedLeft, 0.2, 0.8)), 1)
        expect(levelOf(between(left, 0.8, 0.95)), "still sounding near the sample's end").toBeGreaterThan(0.05)
        expect(levelOf(between(left, 1.1, 1.4)), "and no longer than the sample").toBeLessThan(0.001)
    }, 60000)

    it("keeps sounding on the frames it had while a new transposition loads", async () => {
        const {transpose, requested, deliver, edit, render, close} = await boot(2, 0)
        render(0.2)
        await edit(() => transpose.setValue(12))
        const waiting = render(0.3)
        expect(levelOf(waiting)).toBeGreaterThan(0.05)
        expect(Math.abs(frequencyOf(waiting) - TONE_HZ)).toBeLessThan(6)
        await deliver()
        expect(requested).toEqual([0, 1200])
        render(0.1)
        expect(Math.abs(frequencyOf(render(0.4)) - 2 * TONE_HZ)).toBeLessThan(6)
        close()
    }, 60000)

    it("holds a transposition only while a device plays it", async () => {
        const {nano, transpose, addOther, requested, deliver, edit, liveSamples, close} = await boot(1, 7)
        expect(liveSamples()).toBe(2)
        await edit(() => transpose.setValue(-5))
        await deliver()
        expect(requested.toSorted()).toEqual([-500, 0, 700])
        expect(liveSamples(), "+7 went when -5 was ready").toBe(2)
        await edit(() => transpose.setValue(0))
        expect(liveSamples(), "the stored file needs no request").toBe(1)
        await edit(() => transpose.setValue(3))
        await edit(() => addOther(0))
        await deliver()
        expect(liveSamples()).toBe(2)
        await edit(() => nano.delete())
        expect(liveSamples(), "a deleted Nano lets go of its frames, the other keeps the file").toBe(1)
        close()
    }, 60000)
})
