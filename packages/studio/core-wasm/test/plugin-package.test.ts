// A plugin from its .odplug (plans/done/opendaw-plugin-fold.md, step 7): the engine asks for the plugin's module, the
// studio's PluginPackages answers from the archive, and the engine renders bit identical to the unpacked module.
import * as path from "node:path"
import {readFileSync} from "node:fs"
import {describe, expect, it} from "vitest"
import {isDefined, UUID} from "@opendaw/lib-std"
import {ApparatDeviceBox, AudioUnitBox, NoteEventBox, NoteEventCollectionBox, NoteRegionBox, TrackBox} from "@opendaw/studio-boxes"
import {PluginCatalogue, PluginDevices, ProjectSkeleton, ScriptCompiler, TrackType} from "@opendaw/studio-adapters"
import {BoxGraph, DeviceFields, Field, Int32Field} from "@opendaw/lib-box"
import {PluginPackages} from "../../core/src/plugins/PluginPackages"
import {createFold} from "./helpers/fold-box"
import {createWaveshaper} from "./helpers/waveshaper-box"
import {EuclidBox} from "./helpers/euclid-box"
import {createVelocity} from "./helpers/velocity-box"
import {buildEffectProject, peakOf, renderEffect} from "./helpers/effect-harness"
import {loadFullEngine, PLUGINS_DIST} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"
import {drainDeviceRequests, settleResources} from "../src/boot"
import {compileDeviceModule, fetchDeviceModule, pluginModuleAt} from "../src/engine-modules"

const DIST = path.resolve(__dirname, "../dist")
const ODPLUGS = path.resolve(PLUGINS_DIST, "../odplug")
const QUANTA = 32

// an instrument whose output level is the sum of its sounding pitches over 1000
const INSTRUMENT = `class Processor {
    voices = new Map()
    noteOn(pitch, velocity, cent, id) { this.voices.set(id, pitch) }
    noteOff(id) { this.voices.delete(id) }
    process(output, block) {
        const [l, r] = output
        let level = 0
        for (const pitch of this.voices.values()) { level += pitch / 1000 }
        for (let i = block.s0; i < block.s1; i++) { l[i] += level; r[i] += level }
    }
}`

// an instrument whose output level is the velocity of its sounding notes
const LEVEL_OF_VELOCITY = INSTRUMENT.replace("noteOn(pitch, velocity, cent, id) { this.voices.set(id, pitch) }",
    "noteOn(pitch, velocity, cent, id) { this.voices.set(id, velocity * 1000) }")

// a held note of key 60 and velocity 0.8 through one MIDI effect into an instrument running `code`
const heldNoteProject = (code: string, addEffect: (source: BoxGraph, host: Field) => void) => {
    const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    source.beginTransaction()
    const unit = AudioUnitBox.create(source, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
        box.index.setValue(1)
    })
    const apparat = ApparatDeviceBox.create(source, UUID.generate(), box => {
        box.host.refer(unit.input)
        box.code.setValue("// @apparat js 1 1\n" + code)
    })
    addEffect(source, unit.midiEffects)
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
        box.velocity.setValue(0.8)
    })
    NoteRegionBox.create(source, UUID.generate(), box => {
        box.regions.refer(track.regions)
        box.events.refer(events.owners)
        box.position.setValue(0)
        box.duration.setValue(200_000)
        box.loopDuration.setValue(200_000)
    })
    source.endTransaction()
    new Function(ScriptCompiler.wrap(
        {headerTag: "apparat", registryName: "apparatProcessors", functionName: "apparat"},
        UUID.toString(apparat.address.uuid), 1, code))()
    return source
}

// Velocity pulls the note's velocity of 0.8 to its magnet at 0.9
const velocityProject = () => heldNoteProject(LEVEL_OF_VELOCITY, (source, host) =>
    createVelocity(source, host, {magnetPosition: 0.9, magnetStrength: 1.0, randomAmount: 0.0, offset: 0.0, mix: 1.0}))

// Pitch shifts the note from 60 to 67
const pitchProject = () => heldNoteProject(INSTRUMENT, (source, host) =>
    PluginDevices.createEffect(source, "PitchDeviceBox", UUID.generate(), box => {
        box.host.refer(host)
        box.index.setValue(0)
        DeviceFields.typed(box, "semiTones", Int32Field).setValue(7)
    }))

// Euclid playing three lanes into the instrument, every lane hits on the first step
const euclidProject = () => {
    const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    source.beginTransaction()
    const unit = AudioUnitBox.create(source, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
        box.index.setValue(1)
    })
    const apparat = ApparatDeviceBox.create(source, UUID.generate(), box => {
        box.host.refer(unit.input)
        box.code.setValue("// @apparat js 1 1\n" + INSTRUMENT)
    })
    const device = EuclidBox.create(source, unit.midiEffects)
    ;[[100, 4], [120, 8], [127, 16]].forEach(([note, pulses]) =>
        EuclidBox.rhythm(EuclidBox.addLane(source, device, note), 0, "pulses").setValue(pulses))
    source.endTransaction()
    new Function(ScriptCompiler.wrap(
        {headerTag: "apparat", registryName: "apparatProcessors", functionName: "apparat"},
        UUID.toString(apparat.address.uuid), 1, INSTRUMENT))()
    return source
}

// each plugin driven hard enough to lift its output above `peak`
const PLUGINS = [
    {file: "opendaw.fold-1.0.0.odplug", boxType: "FoldDeviceBox", peak: 0.3, project: () => buildEffectProject(0.3, (source, unit) =>
        createFold(source, unit.audioEffects, {drive: 30.0, overSampling: 0, volume: 0.0}))},
    {file: "opendaw.waveshaper-1.0.0.odplug", boxType: "WaveshaperDeviceBox", peak: 0.3, project: () => buildEffectProject(0.3, (source, unit) =>
        createWaveshaper(source, unit.audioEffects, {equation: "tanh", inputGain: 12.0, outputGain: 0.0, mix: 1.0}))},
    {file: "opendaw.euclid-1.0.0.odplug", boxType: "EuclidDeviceBox", peak: 0.3, project: euclidProject},
    {file: "opendaw.velocity-1.0.0.odplug", boxType: "VelocityDeviceBox", peak: 0.85, project: velocityProject},
    {file: "opendaw.pitch-1.0.0.odplug", boxType: "PitchDeviceBox", peak: 0.065, project: pitchProject},
    // every other audio effect plugin at its defaults on the sine
    ...PluginCatalogue.stock
        .filter(({schema, kind, workers, boxType}) => isDefined(schema) && kind === "audio-effect" && (workers ?? []).length === 0
            && !["FoldDeviceBox", "WaveshaperDeviceBox"].includes(boxType))
        .map(({id, version, boxType}) => ({
            file: `${id}-${version}.odplug`, boxType, peak: 0.0,
            project: () => buildEffectProject(0.3, (source, unit) => PluginDevices.createEffect(source, boxType, UUID.generate(), box => {
                box.host.refer(unit.audioEffects)
                box.index.setValue(0)
            }))
        })),
    // every other MIDI effect plugin at its defaults on a held note
    ...PluginCatalogue.stock
        .filter(({schema, kind, boxes, boxType}) => isDefined(schema) && kind === "midi-effect" && (boxes ?? []).length === 0
            && !["VelocityDeviceBox", "PitchDeviceBox"].includes(boxType))
        .map(({id, version, boxType}) => ({
            file: `${id}-${version}.odplug`, boxType, peak: 0.0,
            project: () => heldNoteProject(INSTRUMENT, (source, host) => PluginDevices.createEffect(source, boxType, UUID.generate(), box => {
                box.host.refer(host)
                box.index.setValue(0)
            }))
        }))
]

describe("a plugin from its .odplug", () => {
    it("refuses a stock plugin's module while no plugins are served", async () => {
        await expect(fetchDeviceModule(DIST, "FoldDeviceBox")).rejects.toThrow(/No module is served for the stock plugin 'FoldDeviceBox'/)
        expect(await fetchDeviceModule(DIST, "acme.none:NoDeviceBox")).toBeNull()
    })
    it.each(PLUGINS)("renders $boxType from the archive bit identical to its unpacked file", async ({file, boxType, peak, project}) => {
        const bytes = readFileSync(path.join(ODPLUGS, file))
        const plugin = await PluginPackages.install(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), true)
        expect(plugin.source).toBe("packed")
        const {engine, memory, link} = await loadFullEngine(48000, () => {}, () => null, {}, [], undefined,
            new Set([boxType]))
        const sync = connectSyncToEngine(engine, memory, project())
        await sync.settle(); engine.bind(); await sync.settle()
        engine.set_metronome_enabled(0)
        const requested: Array<string> = []
        const pending: Set<Promise<unknown>> = new Set()
        const errors: Array<unknown> = []
        const drain = (): void => drainDeviceRequests(engine, memory, boxType => {
            requested.push(boxType)
            return compileDeviceModule(fetchDeviceModule(DIST, boxType, [], pluginModuleAt(PluginPackages.moduleUrl)))
        }, link, pending, error => errors.push(error), drain, () => {})
        drain()
        await settleResources(pending)
        expect(errors).toEqual([])
        expect(requested).toEqual([boxType])
        const len = engine.output_len() >>> 0
        engine.stop(); engine.play()
        const packed = new Float32Array(QUANTA * len)
        for (let quantum = 0; quantum < QUANTA; quantum++) {
            engine.render()
            packed.set(new Float32Array(memory.buffer, engine.output_ptr(), len), quantum * len)
        }
        const unpacked = await renderEffect(project(), QUANTA)
        expect(peakOf(packed)).toBeGreaterThan(peak)
        expect(Array.from(packed)).toEqual(Array.from(unpacked))
    }, 30000)
})
