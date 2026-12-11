// An effect whose module is linked after boot (a plugin loaded on demand) inside a container: the container
// survives the re-wire that follows the link and must build the late effect into its chain.
import {readFileSync} from "node:fs"
import {describe, expect, it} from "vitest"
import {isAbsent, isNull, Nullable, UUID} from "@opendaw/lib-std"
import {
    ApparatDeviceBox, AudioEffectCompositeBox, AudioEffectCompositeCellBox, AudioFxBundlerBox, AudioUnitBox,
    FrequencySplitBox, InstrumentCompositeBox, InstrumentCompositeCellBox, MidSideCompositeBox, NoteEventBox,
    NoteEventCollectionBox, NoteRegionBox, StereoCompositeBox, TrackBox
} from "@opendaw/studio-boxes"
import type {Box, BoxGraph, Field} from "@opendaw/lib-box"
import {DeviceFields, Float32Field} from "@opendaw/lib-box"
import {PluginDevices, ProjectSkeleton, ScriptCompiler, TrackType} from "@opendaw/studio-adapters"
import {buildEffectProject, peakOf} from "./helpers/effect-harness"
import {DEVICE_FILES, loadFullEngine} from "./helpers/load-full-engine"
import {connectSyncToEngine} from "./helpers/connect-sync"
import {drainDeviceRequests, settleResources} from "../src/boot"
import {Pointers} from "@opendaw/studio-enums"

const QUANTA = 48
const LATE = "StereoToolDeviceBox"

// StereoTool at the -72 dB floor: built into the chain it silences the signal, left out it passes the signal
const silencer = (source: BoxGraph, host: Field<Pointers.AudioEffectHost>) =>
    PluginDevices.createEffect(source, LATE, UUID.generate(), box => {
        box.host.refer(host)
        box.index.setValue(0)
        DeviceFields.typed(box, "volume", Float32Field).setValue(-72.0)
    })

const render = async (build: () => BoxGraph, late: boolean): Promise<{out: Float32Array, requested: Array<string>}> => {
    const {engine, memory, link} = await loadFullEngine(48000, () => {}, () => null, {}, [], undefined,
        late ? new Set([LATE]) : new Set())
    const sync = connectSyncToEngine(engine, memory, build())
    await sync.settle(); engine.bind(); await sync.settle()
    const requested: Array<string> = []
    const pending: Set<Promise<unknown>> = new Set()
    const errors: Array<unknown> = []
    const fetchDevice = async (boxType: string): Promise<Nullable<WebAssembly.Module>> => {
        requested.push(boxType)
        const device = DEVICE_FILES.find(entry => entry.boxType === boxType)
        return isAbsent(device) ? null : WebAssembly.compile(readFileSync(device.file))
    }
    const drain = (): void => drainDeviceRequests(engine, memory, fetchDevice, link, pending,
        error => errors.push(error), drain, () => {})
    drain()
    await settleResources(pending)
    expect(errors).toEqual([])
    engine.set_metronome_enabled(0)
    engine.stop(); engine.play()
    const len = engine.output_len() >>> 0
    const out = new Float32Array(QUANTA * len)
    for (let quantum = 0; quantum < QUANTA; quantum++) {
        engine.render()
        out.set(new Float32Array(memory.buffer, engine.output_ptr(), len), quantum * len)
    }
    return {out, requested}
}

const effectContainer = (create: (source: BoxGraph, unit: AudioUnitBox) => Box & {entries: Field<Pointers.AudioEffectCompositeCell>},
                         entryCount: number) => () => buildEffectProject(0.3, (source, unit) => {
    const composite = create(source, unit)
    for (let index = 0; index < entryCount; index++) {
        const entry = AudioEffectCompositeCellBox.create(source, UUID.generate(), box => {
            box.composite.refer(composite.entries)
            box.index.setValue(index)
        })
        silencer(source, entry.audioEffects)
    }
    return composite
})

const atUnit = <T extends {host: {refer(field: Field<Pointers.AudioEffectHost>): void}, index: {setValue(value: number): void}}>
(unit: AudioUnitBox) => (box: T) => {
    box.host.refer(unit.audioEffects)
    box.index.setValue(0)
}

const sine = `class Processor {
    voices = []
    noteOn(pitch, velocity, cent, id) { this.voices.push({id, phase: 0}) }
    noteOff(id) { this.voices = this.voices.filter(voice => voice.id !== id) }
    process(output, block) {
        const [l, r] = output
        for (const voice of this.voices) {
            for (let i = block.s0; i < block.s1; i++) {
                const s = Math.sin(voice.phase * Math.PI * 2) * 0.3
                l[i] += s; r[i] += s
                voice.phase += 440 / sampleRate
            }
        }
    }
}`

// An Instrument Composite on the unit, one layer playing the sine through a silencer in the layer's own chain.
// `nested` puts the sine into an Instrument Composite inside the layer.
const instrumentLayer = (nested: boolean) => (): BoxGraph => {
    const {boxGraph: source, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    source.beginTransaction()
    const unit = AudioUnitBox.create(source, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
        box.index.setValue(1)
    })
    const composite = InstrumentCompositeBox.create(source, UUID.generate(), box => box.host.refer(unit.input))
    const cell = InstrumentCompositeCellBox.create(source, UUID.generate(), box => {
        box.composite.refer(composite.cells)
        box.index.setValue(0)
    })
    silencer(source, cell.audioEffects)
    const innerComposite = nested
        ? InstrumentCompositeBox.create(source, UUID.generate(), box => box.host.refer(cell.instrument))
        : null
    const instrumentCell = isNull(innerComposite) ? cell
        : InstrumentCompositeCellBox.create(source, UUID.generate(), box => {
            box.composite.refer(innerComposite.cells)
            box.index.setValue(0)
        })
    const apparat = ApparatDeviceBox.create(source, UUID.generate(), box => {
        box.host.refer(instrumentCell.instrument)
        box.code.setValue("// @apparat js 1 1\n" + sine)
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
        box.duration.setValue(10_000)
        box.pitch.setValue(60)
        box.velocity.setValue(1.0)
    })
    NoteRegionBox.create(source, UUID.generate(), box => {
        box.regions.refer(track.regions)
        box.events.refer(events.owners)
        box.duration.setValue(10_000)
        box.loopDuration.setValue(10_000)
    })
    source.endTransaction()
    new Function(ScriptCompiler.wrap({headerTag: "apparat", registryName: "apparatProcessors", functionName: "apparat"},
        UUID.toString(apparat.address.uuid), 1, sine))()
    return source
}

const CASES: ReadonlyArray<[string, () => BoxGraph]> = [
    ["Frequency Split, both bands", effectContainer((source, unit) =>
        FrequencySplitBox.create(source, UUID.generate(), atUnit(unit)), 2)],
    ["FX Composite", effectContainer((source, unit) =>
        AudioEffectCompositeBox.create(source, UUID.generate(), atUnit(unit)), 1)],
    ["Stereo Composite", effectContainer((source, unit) =>
        StereoCompositeBox.create(source, UUID.generate(), atUnit(unit)), 2)],
    ["Mid/Side Composite", effectContainer((source, unit) =>
        MidSideCompositeBox.create(source, UUID.generate(), atUnit(unit)), 2)],
    ["FX Bundler", () => buildEffectProject(0.3, (source, unit) => {
        const bundler = AudioFxBundlerBox.create(source, UUID.generate(), atUnit(unit))
        silencer(source, bundler.audioEffects)
        return bundler
    })],
    ["FX Composite inside an FX Bundler", () => buildEffectProject(0.3, (source, unit) => {
        const bundler = AudioFxBundlerBox.create(source, UUID.generate(), atUnit(unit))
        const composite = AudioEffectCompositeBox.create(source, UUID.generate(), box => {
            box.host.refer(bundler.audioEffects)
            box.index.setValue(0)
        })
        const entry = AudioEffectCompositeCellBox.create(source, UUID.generate(), box => {
            box.composite.refer(composite.entries)
            box.index.setValue(0)
        })
        silencer(source, entry.audioEffects)
        return bundler
    })],
    ["Instrument Composite layer", instrumentLayer(false)],
    ["Instrument Composite layer hosting a composite", instrumentLayer(true)]
]

describe("an effect linked late inside a container", () => {
    for (const [name, build] of CASES) {
        it(`${name}: renders as if it was linked at boot`, async () => {
            const eager = await render(build, false)
            const late = await render(build, true)
            expect(late.requested).toContain(LATE)
            expect(peakOf(eager.out)).toBeLessThan(1e-2)
            expect(Array.from(late.out)).toEqual(Array.from(eager.out))
        }, 60000)
    }
})
