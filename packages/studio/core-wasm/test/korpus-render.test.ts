// Renders Korpus 2 configs through the REAL wasm engine (device_korpus.wasm loaded like the
// studio does) and asserts audible, finite output — native render tests cannot catch
// engine-path breaks. Field surface: exciter/object A/object B/routing per the frozen table.
import {describe, expect, it} from "vitest"
import {UUID} from "@opendaw/lib-std"
import {AudioUnitBox, NoteEventBox, NoteEventCollectionBox, NoteRegionBox, TrackBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton, TrackType, PluginDevices} from "@opendaw/studio-adapters"
import {loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"
import {InstrumentDeviceSchemaBox, DeviceFields, Float32Field, Int32Field} from "@opendaw/lib-box"

type Config = {
    name: string
    apply: (box: InstrumentDeviceSchemaBox) => void
    silent?: boolean
}

const CONFIGS: ReadonlyArray<Config> = [
    {name: "strike marimba (default)", apply: _box => {}},
    {name: "gamelan pair (coupled)", apply: box => {
        DeviceFields.typed(box, "objectB", Int32Field).setValue(1)
        DeviceFields.typed(box, "dampingB", Float32Field).setValue(0.75)
        DeviceFields.typed(box, "tuneB", Float32Field).setValue(0.07)
        DeviceFields.typed(box, "couple", Float32Field).setValue(0.25)
    }},
    {name: "bar into skin (serial)", apply: box => {
        DeviceFields.typed(box, "dampingA", Float32Field).setValue(0.3)
        DeviceFields.typed(box, "objectB", Int32Field).setValue(3)
        DeviceFields.typed(box, "dampingB", Float32Field).setValue(0.45)
        DeviceFields.typed(box, "tuneB", Float32Field).setValue(-12)
        DeviceFields.typed(box, "routing", Int32Field).setValue(1)
        DeviceFields.typed(box, "levelB", Float32Field).setValue(0.8)
    }},
    {name: "breath bar", apply: box => {
        DeviceFields.typed(box, "exciter", Int32Field).setValue(1)
        DeviceFields.typed(box, "intensity", Float32Field).setValue(0.45)
    }},
    {name: "bowed vibraphone", apply: box => {
        DeviceFields.typed(box, "exciter", Int32Field).setValue(2)
        DeviceFields.typed(box, "intensity", Float32Field).setValue(0.3)
        DeviceFields.typed(box, "position", Float32Field).setValue(0.25)
        DeviceFields.typed(box, "objectA", Int32Field).setValue(1)
        DeviceFields.typed(box, "dampingA", Float32Field).setValue(0.85)
        DeviceFields.typed(box, "vibrato", Float32Field).setValue(0.15)
    }},
    {name: "picked wire", apply: box => {
        DeviceFields.typed(box, "exciter", Int32Field).setValue(3)
        DeviceFields.typed(box, "intensity", Float32Field).setValue(0.6)
        DeviceFields.typed(box, "position", Float32Field).setValue(0.12)
        DeviceFields.typed(box, "objectA", Int32Field).setValue(5)
        DeviceFields.typed(box, "dampingA", Float32Field).setValue(0.8)
    }},
    {name: "wind pipe", apply: box => {
        DeviceFields.typed(box, "exciter", Int32Field).setValue(4)
        DeviceFields.typed(box, "intensity", Float32Field).setValue(0.55)
        DeviceFields.typed(box, "position", Float32Field).setValue(0.3)
        DeviceFields.typed(box, "objectA", Int32Field).setValue(0)
        DeviceFields.typed(box, "dampingA", Float32Field).setValue(0.5)
        DeviceFields.typed(box, "vibrato", Float32Field).setValue(0.15)
    }},
    {name: "bowed wire into a plate (serial)", apply: box => {
        DeviceFields.typed(box, "exciter", Int32Field).setValue(2)
        DeviceFields.typed(box, "intensity", Float32Field).setValue(0.55)
        DeviceFields.typed(box, "position", Float32Field).setValue(0.12)
        DeviceFields.typed(box, "objectA", Int32Field).setValue(5)
        DeviceFields.typed(box, "dampingA", Float32Field).setValue(0.7)
        DeviceFields.typed(box, "air", Float32Field).setValue(0.7)
        DeviceFields.typed(box, "objectB", Int32Field).setValue(4)
        DeviceFields.typed(box, "routing", Int32Field).setValue(1)
    }},
    {name: "picked banjo over a marimba (coupled)", apply: box => {
        DeviceFields.typed(box, "exciter", Int32Field).setValue(3)
        DeviceFields.typed(box, "objectA", Int32Field).setValue(3)
        DeviceFields.typed(box, "vibrato", Float32Field).setValue(0.4)
        DeviceFields.typed(box, "objectB", Int32Field).setValue(0)
        DeviceFields.typed(box, "tuneB", Float32Field).setValue(-12)
        DeviceFields.typed(box, "couple", Float32Field).setValue(0.5)
    }},
    {name: "wind over a bell", apply: box => {
        DeviceFields.typed(box, "exciter", Int32Field).setValue(4)
        DeviceFields.typed(box, "intensity", Float32Field).setValue(0.55)
        DeviceFields.typed(box, "objectB", Int32Field).setValue(2)
        DeviceFields.typed(box, "tuneB", Float32Field).setValue(12)
    }},
    {name: "heavy mallet, fast bow, deep pick (stroke)", apply: box => {
        DeviceFields.typed(box, "stroke", Float32Field).setValue(1.0)
    }},
    {name: "struck vibraphone tremolo", apply: box => {
        DeviceFields.typed(box, "objectA", Int32Field).setValue(1)
        DeviceFields.typed(box, "dampingA", Float32Field).setValue(0.8)
        DeviceFields.typed(box, "vibrato", Float32Field).setValue(0.5)
        DeviceFields.typed(box, "air", Float32Field).setValue(0.8)
    }},
    {name: "bell ringing a wire with Level A off (serial)", apply: box => {
        DeviceFields.typed(box, "intensity", Float32Field).setValue(0.7)
        DeviceFields.typed(box, "objectA", Int32Field).setValue(2)
        DeviceFields.typed(box, "dampingA", Float32Field).setValue(0.8)
        DeviceFields.typed(box, "levelA", Float32Field).setValue(0.0)
        DeviceFields.typed(box, "objectB", Int32Field).setValue(5)
        DeviceFields.typed(box, "dampingB", Float32Field).setValue(0.9)
        DeviceFields.typed(box, "tuneB", Float32Field).setValue(12.0)
        DeviceFields.typed(box, "routing", Int32Field).setValue(1)
    }},
    {name: "object A alone with Level A off", apply: box => DeviceFields.typed(box, "levelA", Float32Field).setValue(0.0), silent: true},
]

describe("korpus 2 configs through the wasm engine", () => {
    CONFIGS.forEach(({name, apply, silent}) => it(`${name} is ${silent === true ? "silent" : "audible"}`, async () => {
        const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
            ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        source.beginTransaction()
        const unit = AudioUnitBox.create(source, UUID.generate(), box => {
            box.collection.refer(rootBox.audioUnits)
            box.output.refer(primaryAudioBusBox.input)
            box.index.setValue(1)
        })
        PluginDevices.createInstrument(source, "KorpusDeviceBox", UUID.generate(), box => {
            box.host.refer(unit.input)
            apply(box)
        })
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
            box.duration.setValue(3840)
            box.pitch.setValue(57)
            box.velocity.setValue(0.8)
            box.cent.setValue(0)
        })
        NoteRegionBox.create(source, UUID.generate(), box => {
            box.regions.refer(track.regions)
            box.events.refer(events.owners)
            box.position.setValue(0)
            box.duration.setValue(7680)
            box.loopDuration.setValue(7680)
        })
        source.endTransaction()

        const {engine, memory} = await loadFullEngine()
        const sync = connectSyncToEngine(engine, memory, source)
        await sync.settle(); engine.bind(); await sync.settle()
        engine.set_metronome_enabled(0)

        const len = engine.output_len() >>> 0
        const half = len / 2
        const QUANTA = 500 // ~1.3s at 48k/128 — slow bow attacks need room to speak
        let peak = 0
        let finite = true
        engine.stop(); engine.play()
        for (let quantum = 0; quantum < QUANTA; quantum++) {
            engine.render()
            const left = new Float32Array(memory.buffer, engine.output_ptr(), half)
            for (let index = 0; index < half; index++) {
                const sample = left[index]
                if (!Number.isFinite(sample)) {finite = false}
                const magnitude = Math.abs(sample)
                if (magnitude > peak) {peak = magnitude}
            }
        }
        expect(finite, `${name}: non-finite output`).toBe(true)
        if (silent === true) {
            expect(peak, `${name}: must not sound (peak ${peak})`).toBeLessThan(1e-6)
            return
        }
        expect(peak, `${name}: silent through the engine (peak ${peak})`).toBeGreaterThan(1e-3)
        expect(peak, `${name}: blowing up (peak ${peak})`).toBeLessThan(4.0)
    }), 30_000)

    it("switching the exciter live keeps sounding", async () => {
        const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
            ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        source.beginTransaction()
        const unit = AudioUnitBox.create(source, UUID.generate(), box => {
            box.collection.refer(rootBox.audioUnits)
            box.output.refer(primaryAudioBusBox.input)
            box.index.setValue(1)
        })
        const korpus = PluginDevices.createInstrument(source, "KorpusDeviceBox", UUID.generate(), box => {
            box.host.refer(unit.input)
        })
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
            box.duration.setValue(1920)
            box.pitch.setValue(57)
            box.velocity.setValue(0.8)
            box.cent.setValue(0)
        })
        NoteRegionBox.create(source, UUID.generate(), box => {
            box.regions.refer(track.regions)
            box.events.refer(events.owners)
            box.position.setValue(0)
            box.duration.setValue(3840)
            box.loopDuration.setValue(3840)
        })
        source.endTransaction()

        const {engine, memory} = await loadFullEngine()
        const sync = connectSyncToEngine(engine, memory, source)
        await sync.settle(); engine.bind(); await sync.settle()
        engine.set_metronome_enabled(0)

        const len = engine.output_len() >>> 0
        const half = len / 2
        const renderPeak = (quanta: number) => {
            let peak = 0
            for (let quantum = 0; quantum < quanta; quantum++) {
                engine.render()
                const left = new Float32Array(memory.buffer, engine.output_ptr(), half)
                for (let index = 0; index < half; index++) {
                    const magnitude = Math.abs(left[index])
                    if (magnitude > peak) {peak = magnitude}
                }
            }
            return peak
        }
        engine.stop(); engine.play()
        const strikePeak = renderPeak(200)
        expect(strikePeak, `strike before the switch (peak ${strikePeak})`).toBeGreaterThan(1e-3)
        source.beginTransaction()
        DeviceFields.typed(korpus, "exciter", Int32Field).setValue(2)
        DeviceFields.typed(korpus, "objectA", Int32Field).setValue(1)
        DeviceFields.typed(korpus, "dampingA", Float32Field).setValue(0.85)
        source.endTransaction()
        await sync.settle()
        engine.stop(); engine.play()
        const bowPeak = renderPeak(500)
        expect(bowPeak, `bow after the live switch (peak ${bowPeak})`).toBeGreaterThan(1e-3)
    }, 30_000)

    it("the stroke wire reaches the engine", async () => {
        const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
            ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        source.beginTransaction()
        const unit = AudioUnitBox.create(source, UUID.generate(), box => {
            box.collection.refer(rootBox.audioUnits)
            box.output.refer(primaryAudioBusBox.input)
            box.index.setValue(1)
        })
        const korpus = PluginDevices.createInstrument(source, "KorpusDeviceBox", UUID.generate(), box => {
            box.host.refer(unit.input)
            DeviceFields.typed(box, "stroke", Float32Field).setValue(0.0)
        })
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
            box.duration.setValue(1920)
            box.pitch.setValue(45)
            box.velocity.setValue(0.9)
            box.cent.setValue(0)
        })
        NoteRegionBox.create(source, UUID.generate(), box => {
            box.regions.refer(track.regions)
            box.events.refer(events.owners)
            box.position.setValue(0)
            box.duration.setValue(3840)
            box.loopDuration.setValue(3840)
        })
        source.endTransaction()

        const {engine, memory} = await loadFullEngine()
        const sync = connectSyncToEngine(engine, memory, source)
        await sync.settle(); engine.bind(); await sync.settle()
        engine.set_metronome_enabled(0)

        const half = (engine.output_len() >>> 0) / 2
        const renderRms = (quanta: number) => {
            let sum = 0
            for (let quantum = 0; quantum < quanta; quantum++) {
                engine.render()
                const left = new Float32Array(memory.buffer, engine.output_ptr(), half)
                for (let index = 0; index < half; index++) {sum += left[index] * left[index]}
            }
            return Math.sqrt(sum / (quanta * half))
        }
        engine.stop(); engine.play()
        const light = renderRms(200)
        expect(light, `the light head must speak (rms ${light})`).toBeGreaterThan(1e-4)
        source.beginTransaction()
        DeviceFields.typed(korpus, "stroke", Float32Field).setValue(1.0)
        source.endTransaction()
        await sync.settle()
        engine.stop(); engine.play()
        const heavy = renderRms(200)
        // The native mallet-weight law puts ~6dB between the extremes; a dead or crossed wire gives ~0dB.
        expect(heavy, `field 31 must reach the mallet (light rms ${light}, heavy ${heavy})`)
            .toBeGreaterThan(light * 1.3)
    }, 30_000)

    it("the damping knob chokes a ringing note live", async () => {
        const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
            ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        source.beginTransaction()
        const unit = AudioUnitBox.create(source, UUID.generate(), box => {
            box.collection.refer(rootBox.audioUnits)
            box.output.refer(primaryAudioBusBox.input)
            box.index.setValue(1)
        })
        const korpus = PluginDevices.createInstrument(source, "KorpusDeviceBox", UUID.generate(), box => {
            box.host.refer(unit.input)
        })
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
            box.duration.setValue(3840)
            box.pitch.setValue(57)
            box.velocity.setValue(0.9)
            box.cent.setValue(0)
        })
        NoteRegionBox.create(source, UUID.generate(), box => {
            box.regions.refer(track.regions)
            box.events.refer(events.owners)
            box.position.setValue(0)
            box.duration.setValue(7680)
            box.loopDuration.setValue(7680)
        })
        source.endTransaction()

        const {engine, memory} = await loadFullEngine()
        const sync = connectSyncToEngine(engine, memory, source)
        await sync.settle(); engine.bind(); await sync.settle()
        engine.set_metronome_enabled(0)

        const len = engine.output_len() >>> 0
        const half = len / 2
        const renderRms = (quanta: number): number => {
            let sum = 0
            let count = 0
            for (let quantum = 0; quantum < quanta; quantum++) {
                engine.render()
                const left = new Float32Array(memory.buffer, engine.output_ptr(), half)
                for (let index = 0; index < half; index++) {
                    sum += left[index] * left[index]
                    count++
                }
            }
            return Math.sqrt(sum / count)
        }
        engine.stop(); engine.play()
        const ringing = renderRms(100)
        expect(ringing, `marimba must ring before the choke (rms ${ringing})`).toBeGreaterThan(1e-3)
        // The note is still held — only the knob moves. No stop/play: the voice keeps sounding.
        source.beginTransaction()
        DeviceFields.typed(korpus, "dampingA", Float32Field).setValue(0.0)
        source.endTransaction()
        await sync.settle()
        renderRms(100) // let the choke settle through the smoothed live path
        const choked = renderRms(100)
        // Natural decay alone sits near 0.11x here — 0.01 only passes if the choke is live.
        expect(choked, `choked ring must collapse live (rms ${choked} vs ${ringing})`)
            .toBeLessThan(ringing * 0.01)
    }, 30_000)
})
