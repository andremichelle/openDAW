// Numeric parity of the parameter VALUE MAPPINGS between the Rust wasm devices and the TS BoxAdapters (the
// source of truth per convention). Each device wasm is instantiated standalone with a stub host whose
// `host_bind_parameter` records the u16 field path and returns sequential ids, so `init` yields the ordered
// (id, fieldPath) table. The device's `map_parameter(id, unit)` export then returns the REAL value the device
// would store for a UNIT automation value, which must match the TS adapter's `valueMapping.y(unit)` for the
// parameter at the same field path. Every wasm-bound parameter must have a TS adapter parameter and vice
// versa (documented engine-level exceptions aside).
import {describe, expect, it} from "vitest"
import * as path from "node:path"
import {readFileSync} from "node:fs"
import {Arrays, isDefined, Option, Optional, panic, Terminable, UUID} from "@opendaw/lib-std"
import {
    Address,
    BooleanField,
    BoxGraph,
    Constraints,
    DeviceFields,
    Float32Field,
    Int32Field,
    PrimitiveType,
    PointerField
} from "@opendaw/lib-box"
import {createFold} from "./helpers/fold-box"
import {createWaveshaper} from "./helpers/waveshaper-box"
import {EuclidBox} from "./helpers/euclid-box"
import {deviceModuleFile} from "./helpers/load-full-engine"
import {
    AudioFileBox,
    AudioUnitBox,
    PlayfieldDeviceBox,
    PlayfieldSampleBox,
    ApparatDeviceBox,
    GrooveShuffleBox,
    SpielwerkDeviceBox,
    WerkstattDeviceBox,
    LfoModulatorBox,
    MacroModulatorBox,
    RandomModulatorBox,
    StepsModulatorBox
} from "@opendaw/studio-boxes"
import {createVelocity} from "./helpers/velocity-box"
import {
    AutomatableParameterFieldAdapter, BoxAdapters, BoxAdaptersContext, 
    PluginAudioEffectAdapter, PluginInstrumentAdapter, PluginMidiEffectAdapter,
    ParameterFieldAdapters, PlayfieldSampleBoxAdapter, ProjectSkeleton,
    SampleLoader, SampleLoaderManager,
    LfoModulatorBoxAdapter, MacroModulatorBoxAdapter, RandomModulatorBoxAdapter,
    StepsModulatorBoxAdapter, PluginDevices, PluginBoxes} from "@opendaw/studio-adapters"
import {DEVICE_STACK_SIZE, DeviceExports, parseDylink} from "../src/device-linker"

const SAMPLE_RATE = 48000
const GRID = [0.0, 0.25, 0.5, 0.75, 1.0]
const PAGE = 65536

const fieldPath = (address: Address): string => Array.from(address.fieldKeys).join(",")
const alignUp = (value: number, alignment: number): number => Math.ceil(value / alignment) * alignment

type WasmParameter = {id: number, path: string}
type WasmDevice = {
    parameters: ReadonlyArray<WasmParameter>
    map: (id: number, unit: number) => number
    // Push a raw wire `(kind, value, modulation)` at a parameter, exactly as the engine's update clock does.
    push: (id: number, kind: number, value: number, modulation: number) => void
}

// `map_parameter` is a test-only export the parity devices carry; the scriptable ones and the preset
// samplers have no static mapping table, so the wire sweep loads them without it.
const loadWasmDevice = (file: string, requireMapping: boolean = true): WasmDevice => {
    const module = new WebAssembly.Module(readFileSync(deviceModuleFile(file)))
    const {memorySize, tableSize} = parseDylink(module)
    const memory = new WebAssembly.Memory({initial: 256})
    const table = new WebAssembly.Table({initial: Math.max(tableSize, 1), element: "anyfunc"})
    const memoryBase = 1024
    const stackBase = alignUp(memoryBase + memorySize, 16)
    const stackTop = stackBase + DEVICE_STACK_SIZE
    const parameters: Array<WasmParameter> = []
    const env: Record<string, unknown> = {
        memory, __indirect_function_table: table,
        __memory_base: new WebAssembly.Global({value: "i32", mutable: false}, memoryBase),
        __table_base: new WebAssembly.Global({value: "i32", mutable: false}, 0),
        __stack_pointer: new WebAssembly.Global({value: "i32", mutable: true}, stackTop),
        host_bind_parameter: (pathPtr: number, pathLen: number): number => {
            const keys = Array.from(new Uint16Array(memory.buffer, pathPtr, pathLen))
            const id = parameters.length
            parameters.push({id, path: keys.join(",")})
            return id
        }
    }
    for (const record of WebAssembly.Module.imports(module)) {
        if (record.kind === "function" && !isDefined(env[record.name])) {
            env[record.name] = (): number => 0
        }
    }
    const exports = new WebAssembly.Instance(module, {env: env as WebAssembly.ModuleImports})
        .exports as unknown as DeviceExports & {map_parameter: (id: number, unit: number) => number}
    exports.__wasm_apply_data_relocs?.()
    exports.__wasm_call_ctors?.()
    const statePtr = alignUp(stackTop, 16)
    const needed = alignUp(statePtr + exports.state_size(SAMPLE_RATE) + PAGE, PAGE)
    const havePages = memory.buffer.byteLength / PAGE
    if (needed / PAGE > havePages) {memory.grow(needed / PAGE - havePages)}
    exports.init?.(statePtr, SAMPLE_RATE)
    if (requireMapping) {
        expect(typeof exports.map_parameter, `${file} misses the map_parameter export`).toBe("function")
    }
    return {
        parameters,
        map: (id, unit) => exports.map_parameter(id, unit),
        push: (id, kind, value, modulation) => exports.parameter_changed?.(statePtr, id, kind, value, modulation)
    }
}

// The boxes under test, hosted in a minimal skeleton: one unit carries every audio/midi effect, instruments
// get their own units (one `input` slot each), the Playfield slot sits in a Playfield with a file reference.
const buildBoxes = () => {
    const {boxGraph, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    boxGraph.beginTransaction()
    const createUnit = (index: number): AudioUnitBox => AudioUnitBox.create(boxGraph, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
        box.index.setValue(index)
    })
    const effectUnit = createUnit(1)
    const compressor = PluginDevices.createEffect(boxGraph, "CompressorDeviceBox", UUID.generate(), box => {box.host.refer(effectUnit.audioEffects); box.index.setValue(0)})
    const corrode = PluginDevices.createEffect(boxGraph, "CorrodeDeviceBox", UUID.generate(), box => {box.host.refer(effectUnit.audioEffects); box.index.setValue(17)})
    const crusher = PluginDevices.createEffect(boxGraph, "CrusherDeviceBox", UUID.generate(), box => {box.host.refer(effectUnit.audioEffects); box.index.setValue(1)})
    const dattorro = PluginDevices.createEffect(boxGraph, "DattorroReverbDeviceBox", UUID.generate(), box => {box.host.refer(effectUnit.audioEffects); box.index.setValue(2)})
    const convolver = PluginDevices.createEffect(boxGraph, "ConvolverDeviceBox", UUID.generate(), box => {box.host.refer(effectUnit.audioEffects); box.index.setValue(16)})
    const delay = PluginDevices.createEffect(boxGraph, "DelayDeviceBox", UUID.generate(), box => {box.host.refer(effectUnit.audioEffects); box.index.setValue(3)})
    const fold = createFold(boxGraph, effectUnit.audioEffects, {drive: 0, overSampling: 0, volume: 0}, 4)
    const gate = PluginDevices.createEffect(boxGraph, "GateDeviceBox", UUID.generate(), box => {box.host.refer(effectUnit.audioEffects); box.index.setValue(5)})
    const maximizer = PluginDevices.createEffect(boxGraph, "MaximizerDeviceBox", UUID.generate(), box => {box.host.refer(effectUnit.audioEffects); box.index.setValue(6)})
    const neuralAmp = PluginDevices.createEffect(boxGraph, "NeuralAmpDeviceBox", UUID.generate(), box => {box.host.refer(effectUnit.audioEffects); box.index.setValue(7)})
    const revamp = PluginDevices.createEffect(boxGraph, "RevampDeviceBox", UUID.generate(), box => {box.host.refer(effectUnit.audioEffects); box.index.setValue(8)})
    const reverb = PluginDevices.createEffect(boxGraph, "ReverbDeviceBox", UUID.generate(), box => {box.host.refer(effectUnit.audioEffects); box.index.setValue(9)})
    const stereoTool = PluginDevices.createEffect(boxGraph, "StereoToolDeviceBox", UUID.generate(), box => {box.host.refer(effectUnit.audioEffects); box.index.setValue(10)})
    const tidal = PluginDevices.createEffect(boxGraph, "TidalDeviceBox", UUID.generate(), box => {box.host.refer(effectUnit.audioEffects); box.index.setValue(11)})
    const vocoder = PluginDevices.createEffect(boxGraph, "VocoderDeviceBox", UUID.generate(), box => {box.host.refer(effectUnit.audioEffects); box.index.setValue(12)})
    const waveshaper = createWaveshaper(boxGraph, effectUnit.audioEffects, {equation: "hardclip", inputGain: 0, outputGain: 0, mix: 1}, 13)
    const autotune = PluginDevices.createEffect(boxGraph, "AutotuneDeviceBox", UUID.generate(), box => {box.host.refer(effectUnit.audioEffects); box.index.setValue(14)})
    const arpeggio = PluginDevices.createEffect(boxGraph, "ArpeggioDeviceBox", UUID.generate(), box => {box.host.refer(effectUnit.midiEffects); box.index.setValue(0)})
    const pitch = PluginDevices.createEffect(boxGraph, "PitchDeviceBox", UUID.generate(), box => {box.host.refer(effectUnit.midiEffects); box.index.setValue(1)})
    const velocity = createVelocity(boxGraph, effectUnit.midiEffects, {}, 2)
    const noteFilter = PluginDevices.createEffect(boxGraph, "NoteFilterDeviceBox", UUID.generate(), box => {box.host.refer(effectUnit.midiEffects); box.index.setValue(3)})
    const scaleMatrix = PluginDevices.createEffect(boxGraph, "ScaleMatrixDeviceBox", UUID.generate(), box => {box.host.refer(effectUnit.midiEffects); box.index.setValue(5)})
    const chordKeys = PluginDevices.createEffect(boxGraph, "ChordKeysDeviceBox", UUID.generate(), box => {box.host.refer(effectUnit.midiEffects); box.index.setValue(6)})
    const euclid = EuclidBox.create(boxGraph, effectUnit.midiEffects)
    euclid.index.setValue(7)
    const vaporisateurUnit = createUnit(2)
    const nanoUnit = createUnit(3)
    const playfieldUnit = createUnit(4)
    const vaporisateur = PluginDevices.createInstrument(boxGraph, "VaporisateurDeviceBox", UUID.generate(), box => box.host.refer(vaporisateurUnit.input))
    const neonUnit = createUnit(5)
    const neon = PluginDevices.createInstrument(boxGraph, "NeonDeviceBox", UUID.generate(), box => box.host.refer(neonUnit.input))
    const tubularUnit = createUnit(30)
    const tubular = PluginDevices.createInstrument(boxGraph, "TubularDeviceBox", UUID.generate(), box => box.host.refer(tubularUnit.input))
    const surgeonUnit = createUnit(41)
    const surgeon = PluginDevices.createInstrument(boxGraph, "SurgeonDeviceBox", UUID.generate(), box => box.host.refer(surgeonUnit.input))
    const kickUnit = createUnit(90)
    const openDrumKick = PluginDevices.createInstrument(boxGraph, "OpenDrumKickDeviceBox", UUID.generate(), box => box.host.refer(kickUnit.input))
    const openDrumSnareUnit = createUnit(91)
    const openDrumSnare = PluginDevices.createInstrument(boxGraph, "OpenDrumSnareDeviceBox", UUID.generate(), box => box.host.refer(openDrumSnareUnit.input))
    const openDrumClapUnit = createUnit(92)
    const openDrumClap = PluginDevices.createInstrument(boxGraph, "OpenDrumClapDeviceBox", UUID.generate(), box => box.host.refer(openDrumClapUnit.input))
    const openDrumTomUnit = createUnit(93)
    const openDrumTom = PluginDevices.createInstrument(boxGraph, "OpenDrumTomDeviceBox", UUID.generate(), box => box.host.refer(openDrumTomUnit.input))
    const openDrumRimUnit = createUnit(94)
    const openDrumRim = PluginDevices.createInstrument(boxGraph, "OpenDrumRimDeviceBox", UUID.generate(), box => box.host.refer(openDrumRimUnit.input))
    const openDrumHatUnit = createUnit(95)
    const openDrumHat = PluginDevices.createInstrument(boxGraph, "OpenDrumHatDeviceBox", UUID.generate(), box => box.host.refer(openDrumHatUnit.input))
    const openDrumShakerUnit = createUnit(96)
    const openDrumShaker = PluginDevices.createInstrument(boxGraph, "OpenDrumShakerDeviceBox", UUID.generate(), box => box.host.refer(openDrumShakerUnit.input))
    const openDrumCymbalUnit = createUnit(97)
    const openDrumCymbal = PluginDevices.createInstrument(boxGraph, "OpenDrumCymbalDeviceBox", UUID.generate(), box => box.host.refer(openDrumCymbalUnit.input))
    const openDrumBellUnit = createUnit(98)
    const openDrumBell = PluginDevices.createInstrument(boxGraph, "OpenDrumBellDeviceBox", UUID.generate(), box => box.host.refer(openDrumBellUnit.input))
    const openDrumPercUnit = createUnit(99)
    const openDrumPerc = PluginDevices.createInstrument(boxGraph, "OpenDrumPercDeviceBox", UUID.generate(), box => box.host.refer(openDrumPercUnit.input))
    const nano = PluginDevices.createInstrument(boxGraph, "NanoDeviceBox", UUID.generate(), box => box.host.refer(nanoUnit.input))
    const samplerUnit = createUnit(40)
    const sampler = PluginDevices.createInstrument(boxGraph, "SamplerDeviceBox", UUID.generate(), box => box.host.refer(samplerUnit.input))
    const playfield = PlayfieldDeviceBox.create(boxGraph, UUID.generate(), box => box.host.refer(playfieldUnit.input))
    const file = AudioFileBox.create(boxGraph, UUID.generate(), box => {
        box.startInSeconds.setValue(0.0)
        box.endInSeconds.setValue(1.0)
        box.fileName.setValue("synthetic")
    })
    const playfieldSample = PlayfieldSampleBox.create(boxGraph, UUID.generate(), box => {
        box.device.refer(playfield.samples)
        box.file.refer(file)
        box.index.setValue(60)
    })
    const groove = GrooveShuffleBox.create(boxGraph, UUID.generate(), box => {box.label.setValue("Shuffle"); box.duration.setValue(480)})
    const zeitgeist = PluginDevices.createEffect(boxGraph, "ZeitgeistDeviceBox", UUID.generate(), box => {box.host.refer(effectUnit.midiEffects); DeviceFields.typed(box, "groove", PointerField).refer(groove); box.index.setValue(3)})
    const werkstatt = WerkstattDeviceBox.create(boxGraph, UUID.generate(), box => {box.host.refer(effectUnit.audioEffects); box.index.setValue(15)})
    const spielwerk = SpielwerkDeviceBox.create(boxGraph, UUID.generate(), box => {box.host.refer(effectUnit.midiEffects); box.index.setValue(4)})
    const apparatUnit = createUnit(6)
    const apparat = ApparatDeviceBox.create(boxGraph, UUID.generate(), box => box.host.refer(apparatUnit.input))
    const cubedUnit = createUnit(7)
    const cubed = PluginDevices.createInstrument(boxGraph, "CubedDeviceBox", UUID.generate(), box => box.host.refer(cubedUnit.input))
    const korpusUnit = createUnit(11)
    const kesselUnit = createUnit(20)
    const kessel = PluginDevices.createInstrument(boxGraph, "KesselDeviceBox", UUID.generate(), box => box.host.refer(kesselUnit.input))
    const wummsUnit = createUnit(21)
    const knarzUnit = createUnit(22)
    const schnipselUnit = createUnit(23)
    const bernsteinUnit = createUnit(25)
    const bernstein = PluginDevices.createInstrument(boxGraph, "BernsteinDeviceBox", UUID.generate(), box => box.host.refer(bernsteinUnit.input))
    const murmelUnit = createUnit(26)
    const murmel = PluginDevices.createInstrument(boxGraph, "MurmelDeviceBox", UUID.generate(), box => box.host.refer(murmelUnit.input))
    const didgeridooUnit = createUnit(28)
    const didgeridoo = PluginDevices.createInstrument(boxGraph, "DidgeridooDeviceBox", UUID.generate(), box => box.host.refer(didgeridooUnit.input))
    const handpanUnit = createUnit(30)
    const handpan = PluginDevices.createInstrument(boxGraph, "HandpanDeviceBox", UUID.generate(), box => box.host.refer(handpanUnit.input))
    const obertongesangUnit = createUnit(29)
    const obertongesang = PluginDevices.createInstrument(boxGraph, "ObertongesangDeviceBox", UUID.generate(), box => box.host.refer(obertongesangUnit.input))
    const zappelUnit = createUnit(27)
    const zappel = PluginDevices.createInstrument(boxGraph, "ZappelDeviceBox", UUID.generate(), box => box.host.refer(zappelUnit.input))
    const klangkreisUnit = createUnit(24)
    const klangkreis = PluginDevices.createInstrument(boxGraph, "KlangkreisDeviceBox", UUID.generate(), box => box.host.refer(klangkreisUnit.input))
    const schnipsel = PluginDevices.createInstrument(boxGraph, "SchnipselDeviceBox", UUID.generate(), box => box.host.refer(schnipselUnit.input))
    const wumms = PluginDevices.createInstrument(boxGraph, "WummsDeviceBox", UUID.generate(), box => box.host.refer(wummsUnit.input))
    const knarz = PluginDevices.createInstrument(boxGraph, "KnarzDeviceBox", UUID.generate(), box => box.host.refer(knarzUnit.input))
    const korpus = PluginDevices.createInstrument(boxGraph, "KorpusDeviceBox", UUID.generate(), box => box.host.refer(korpusUnit.input))
    const guitarUnit = createUnit(12)
    const guitar = PluginDevices.createInstrument(boxGraph, "GuitarDeviceBox", UUID.generate(), box => box.host.refer(guitarUnit.input))
    const soundfontUnit = createUnit(8)
    const soundfont = PluginDevices.createInstrument(boxGraph, "SoundfontDeviceBox", UUID.generate(), box => box.host.refer(soundfontUnit.input))
    const lfoModulator = LfoModulatorBox.create(boxGraph, UUID.generate(), box => {box.collection.refer(rootBox.modulators); box.index.setValue(0)})
    const stepsModulator = StepsModulatorBox.create(boxGraph, UUID.generate(), box => {box.collection.refer(rootBox.modulators); box.index.setValue(1)})
    const macroModulator = MacroModulatorBox.create(boxGraph, UUID.generate(), box => {box.collection.refer(rootBox.modulators); box.index.setValue(2)})
    const randomModulator = RandomModulatorBox.create(boxGraph, UUID.generate(), box => {box.collection.refer(rootBox.modulators); box.index.setValue(3)})
    boxGraph.endTransaction()
    return {boxGraph, zeitgeist, werkstatt, spielwerk, apparat, bernstein, cubed, didgeridoo, handpan, kessel, klangkreis, knarz, murmel, obertongesang, schnipsel, wumms, zappel, korpus, guitar, soundfont, compressor, convolver, corrode, crusher, dattorro, delay, fold, gate, maximizer, neuralAmp, revamp, reverb,
        stereoTool, tidal, vocoder, waveshaper, autotune, arpeggio, pitch, noteFilter, scaleMatrix, chordKeys, euclid, velocity, vaporisateur, neon, tubular, surgeon, openDrumKick, openDrumSnare, openDrumClap, openDrumTom, openDrumRim, openDrumHat, openDrumShaker, openDrumCymbal, openDrumBell, openDrumPerc, nano, sampler, playfieldSample,
        lfoModulator, stepsModulator, macroModulator, randomModulator}
}

const boxes = buildBoxes()

class RecordingParameterFieldAdapters extends ParameterFieldAdapters {
    readonly recorded: Array<AutomatableParameterFieldAdapter> = []
    register(adapter: AutomatableParameterFieldAdapter) {
        this.recorded.push(adapter)
        return super.register(adapter)
    }
}

const stubSampleLoader = (uuid: UUID.Bytes): SampleLoader => ({
    get data() {return Option.None},
    get peaks() {return Option.None},
    get uuid() {return uuid},
    get meta() {return Option.None},
    get state() {return {type: "idle"} as const},
    invalidate: () => {},
    subscribe: () => Terminable.Empty
})

const stubSampleManager = (): SampleLoaderManager => ({
    getOrCreate: (uuid: UUID.Bytes) => stubSampleLoader(uuid),
    record: () => {},
    invalidate: () => {},
    remove: () => {},
    register: () => Terminable.Empty
})

const createContext = (boxGraph: BoxGraph, recorder: RecordingParameterFieldAdapters): BoxAdaptersContext => {
    const context: BoxAdaptersContext = {
        get boxGraph() {return boxGraph},
        get boxAdapters() {return boxAdapters},
        get sampleManager() {return sampleManager},
        get soundfontManager() {return panic("soundfontManager unused")},
        get rootBoxAdapter() {return panic("rootBoxAdapter unused")},
        get timelineBoxAdapter() {return panic("timelineBoxAdapter unused")},
        get liveStreamReceiver() {return panic("liveStreamReceiver unused")},
        get liveStreamBroadcaster() {return panic("liveStreamBroadcaster unused")},
        get clipSequencing() {return panic("clipSequencing unused")},
        get parameterFieldAdapters() {return recorder},
        get tempoMap() {return panic("tempoMap unused")},
        get isMainThread() {return false},
        get isAudioContext() {return true},
        terminate: () => {}
    }
    const boxAdapters = new BoxAdapters(context)
    const sampleManager = stubSampleManager()
    return context
}

type TsParameter = {path: string, adapter: AutomatableParameterFieldAdapter}

const collectTsParameters = (create: (context: BoxAdaptersContext) => {terminate(): void}): ReadonlyArray<TsParameter> => {
    const recorder = new RecordingParameterFieldAdapters()
    const adapter = create(createContext(boxes.boxGraph, recorder))
    const parameters = recorder.recorded.map(parameter => ({path: fieldPath(parameter.address), adapter: parameter}))
    adapter.terminate()
    return parameters
}

type DeviceCase = {
    name: string
    file: string
    createAdapter: (context: BoxAdaptersContext) => {terminate(): void}
    // TS adapter parameters the wasm device intentionally does NOT bind (engine-level handling elsewhere).
    tsOnly: ReadonlyArray<string>
}

const CASES: ReadonlyArray<DeviceCase> = [
    {name: "arpeggio", file: "device_arpeggio.wasm",
        createAdapter: context => new PluginMidiEffectAdapter(context, boxes.arpeggio), tsOnly: []},
    {name: "autotune", file: "device_autotune.wasm",
        createAdapter: context => new PluginAudioEffectAdapter(context, boxes.autotune), tsOnly: []},
    {name: "compressor", file: "device_compressor.wasm",
        createAdapter: context => new PluginAudioEffectAdapter(context, boxes.compressor), tsOnly: []},
    {name: "convolver", file: "device_convolver.wasm",
        createAdapter: context => new PluginAudioEffectAdapter(context, boxes.convolver), tsOnly: []},
    {name: "corrode", file: "device_corrode.wasm",
        createAdapter: context => new PluginAudioEffectAdapter(context, boxes.corrode), tsOnly: []},
    {name: "crusher", file: "device_crusher.wasm",
        createAdapter: context => new PluginAudioEffectAdapter(context, boxes.crusher), tsOnly: []},
    {name: "dattorro-reverb", file: "device_dattorro_reverb.wasm",
        createAdapter: context => new PluginAudioEffectAdapter(context, boxes.dattorro), tsOnly: []},
    {name: "delay", file: "device_delay.wasm",
        createAdapter: context => new PluginAudioEffectAdapter(context, boxes.delay), tsOnly: []},
    {name: "fold", file: "device_fold.wasm",
        createAdapter: context => new PluginAudioEffectAdapter(context, boxes.fold), tsOnly: []},
    {name: "gate", file: "device_gate.wasm",
        createAdapter: context => new PluginAudioEffectAdapter(context, boxes.gate), tsOnly: []},
    {name: "neon", file: "device_neon.wasm",
        createAdapter: context => new PluginInstrumentAdapter(context, boxes.neon), tsOnly: []},
    {name: "tubular", file: "device_tubular.wasm",
        createAdapter: context => new PluginInstrumentAdapter(context, boxes.tubular), tsOnly: []},
    {name: "surgeon", file: "device_surgeon.wasm",
        createAdapter: context => new PluginInstrumentAdapter(context, boxes.surgeon), tsOnly: []},
    {name: "opendrum-kick", file: "device_opendrum_kick.wasm",
        createAdapter: context => new PluginInstrumentAdapter(context, boxes.openDrumKick), tsOnly: []},
    {name: "opendrum-snare", file: "device_opendrum_snare.wasm",
        createAdapter: context => new PluginInstrumentAdapter(context, boxes.openDrumSnare), tsOnly: []},
    {name: "opendrum-clap", file: "device_opendrum_clap.wasm",
        createAdapter: context => new PluginInstrumentAdapter(context, boxes.openDrumClap), tsOnly: []},
    {name: "opendrum-tom", file: "device_opendrum_tom.wasm",
        createAdapter: context => new PluginInstrumentAdapter(context, boxes.openDrumTom), tsOnly: []},
    {name: "opendrum-rim", file: "device_opendrum_rim.wasm",
        createAdapter: context => new PluginInstrumentAdapter(context, boxes.openDrumRim), tsOnly: []},
    {name: "opendrum-hat", file: "device_opendrum_hat.wasm",
        createAdapter: context => new PluginInstrumentAdapter(context, boxes.openDrumHat), tsOnly: []},
    {name: "opendrum-shaker", file: "device_opendrum_shaker.wasm",
        createAdapter: context => new PluginInstrumentAdapter(context, boxes.openDrumShaker), tsOnly: []},
    {name: "opendrum-cymbal", file: "device_opendrum_cymbal.wasm",
        createAdapter: context => new PluginInstrumentAdapter(context, boxes.openDrumCymbal), tsOnly: []},
    {name: "opendrum-bell", file: "device_opendrum_bell.wasm",
        createAdapter: context => new PluginInstrumentAdapter(context, boxes.openDrumBell), tsOnly: []},
    {name: "opendrum-perc", file: "device_opendrum_perc.wasm",
        createAdapter: context => new PluginInstrumentAdapter(context, boxes.openDrumPerc), tsOnly: []},
    {name: "maximizer", file: "device_maximizer.wasm",
        createAdapter: context => new PluginAudioEffectAdapter(context, boxes.maximizer), tsOnly: []},
    {name: "nano", file: "device_nano.wasm",
        createAdapter: context => new PluginInstrumentAdapter(context, boxes.nano), tsOnly: []},
    {name: "sampler", file: "device_sampler.wasm",
        createAdapter: context => new PluginInstrumentAdapter(context, boxes.sampler), tsOnly: []},
    {name: "neural-amp", file: "device_neural_amp.wasm",
        createAdapter: context => new PluginAudioEffectAdapter(context, boxes.neuralAmp), tsOnly: []},
    {name: "note-filter", file: "device_note_filter.wasm",
        createAdapter: context => new PluginMidiEffectAdapter(context, boxes.noteFilter), tsOnly: []},
    {name: "scale-matrix", file: "device_scale_matrix.wasm",
        createAdapter: context => new PluginMidiEffectAdapter(context, boxes.scaleMatrix), tsOnly: []},
    {name: "chord-keys", file: "device_chord_keys.wasm",
        createAdapter: context => new PluginMidiEffectAdapter(context, boxes.chordKeys), tsOnly: []},
    {name: "euclid", file: "device_euclid.wasm",
        createAdapter: context => new PluginMidiEffectAdapter(context, boxes.euclid), tsOnly: []},
    {name: "pitch", file: "device_pitch.wasm",
        createAdapter: context => new PluginMidiEffectAdapter(context, boxes.pitch), tsOnly: []},
    {name: "playfield-sample", file: "device_playfield_sample.wasm",
        createAdapter: context => new PlayfieldSampleBoxAdapter(context, boxes.playfieldSample),
        // mute / solo / exclude are composite-child routing flags the engine reads via the Playfield
        // composite registration (childMuteKey / childSoloKey / excludeKey), not device parameters.
        tsOnly: [fieldPath(boxes.playfieldSample.mute.address), fieldPath(boxes.playfieldSample.solo.address),
            fieldPath(boxes.playfieldSample.exclude.address),
            // volume / panning are the slot's channel STRIP, applied by the composite engine-side, not the device.
            fieldPath(boxes.playfieldSample.volume.address), fieldPath(boxes.playfieldSample.panning.address)]},
    {name: "revamp", file: "device_revamp.wasm",
        createAdapter: context => new PluginAudioEffectAdapter(context, boxes.revamp), tsOnly: []},
    {name: "reverb", file: "device_reverb.wasm",
        createAdapter: context => new PluginAudioEffectAdapter(context, boxes.reverb), tsOnly: []},
    {name: "stereo-tool", file: "device_stereo_tool.wasm",
        createAdapter: context => new PluginAudioEffectAdapter(context, boxes.stereoTool), tsOnly: []},
    {name: "tidal", file: "device_tidal.wasm",
        createAdapter: context => new PluginAudioEffectAdapter(context, boxes.tidal), tsOnly: []},
    {name: "vaporisateur", file: "device_vaporisateur.wasm",
        createAdapter: context => new PluginInstrumentAdapter(context, boxes.vaporisateur),
        // the schema's noise generator is unused by BOTH DSPs (see device-vaporisateur lib.rs header); the
        // TS adapter still wraps its parameters, the wasm device binds none.
        tsOnly: [fieldPath(PluginBoxes.fieldAt(boxes.vaporisateur, "noise.volume").address), fieldPath(PluginBoxes.fieldAt(boxes.vaporisateur, "noise.attack").address),
            fieldPath(PluginBoxes.fieldAt(boxes.vaporisateur, "noise.hold").address), fieldPath(PluginBoxes.fieldAt(boxes.vaporisateur, "noise.release").address)]},
    {name: "velocity", file: "device_velocity.wasm",
        createAdapter: context => new PluginMidiEffectAdapter(context, boxes.velocity), tsOnly: []},
    {name: "vocoder", file: "device_vocoder.wasm",
        createAdapter: context => new PluginAudioEffectAdapter(context, boxes.vocoder), tsOnly: []},
    {name: "waveshaper", file: "device_waveshaper.wasm",
        createAdapter: context => new PluginAudioEffectAdapter(context, boxes.waveshaper), tsOnly: []}
]

const expectValue = (rust: number, tsValue: unknown, type: PrimitiveType, label: string): void => {
    if (typeof tsValue === "boolean") {
        expect(rust, label).toBe(tsValue ? 1.0 : 0.0)
        return
    }
    expect(typeof tsValue, label).toBe("number")
    const expected = tsValue as number
    if (type === PrimitiveType.Int32) {
        expect(rust, label).toBe(expected)
        return
    }
    if (!Number.isFinite(expected)) {
        expect(rust, label).toBe(expected)
        return
    }
    const tolerance = Math.max(1e-5, Math.abs(expected) * 1e-4)
    expect(Math.abs(rust - expected), `${label} rust=${rust} ts=${expected}`).toBeLessThanOrEqual(tolerance)
}

describe("param mapping parity (wasm device vs TS BoxAdapter)", () => {
    for (const {name, file, createAdapter, tsOnly} of CASES) {
        it(name, () => {
            const wasm = loadWasmDevice(file)
            const tsParameters = collectTsParameters(createAdapter)
            const tsByPath = new Map(tsParameters.map(parameter => [parameter.path, parameter]))
            const rustPaths = new Set(wasm.parameters.map(parameter => parameter.path))
            const missingInTs = wasm.parameters.filter(parameter => !tsByPath.has(parameter.path))
                .map(parameter => parameter.path)
            const missingInRust = tsParameters
                .filter(parameter => !rustPaths.has(parameter.path) && !tsOnly.includes(parameter.path))
                .map(parameter => parameter.path)
            expect(missingInTs, `${name}: wasm-bound field paths without a TS adapter parameter`).toEqual([])
            expect(missingInRust, `${name}: TS adapter parameters the wasm device never binds`).toEqual([])
            expect(wasm.parameters.length, `${name}: binds at least one parameter`).toBeGreaterThan(0)
            for (const {id, path: keyPath} of wasm.parameters) {
                const ts = tsByPath.get(keyPath)
                if (!isDefined(ts)) {continue}
                for (const unit of GRID) {
                    expectValue(wasm.map(id, unit), ts.adapter.valueMapping.y(unit), ts.adapter.type,
                        `${name} [${keyPath}] '${ts.adapter.name}' @ ${unit}`)
                }
            }
        })
    }
})

// The box schema constraints and the adapter ValueMapping must describe the same range. The schema is what
// project files and headless writers see, the mapping is what the UI and `setValue` actually clamp to, so a
// disagreement lets a legal box value collapse on round-trip, or lets the UI express a value the schema denies.
const floatRange = (constraints: Constraints.Float32): Optional<{min: number, max: number}> => {
    if (constraints === "unipolar") {return {min: 0.0, max: 1.0}}
    if (constraints === "bipolar") {return {min: -1.0, max: 1.0}}
    if (typeof constraints === "string") {return undefined}
    return {min: constraints.min, max: constraints.max}
}

// A modulator is not a plugin, so the probe is `engine.wasm`'s `map_modulator_parameter`, not a device's.
type ModulatorCase = {
    name: string
    kind: number
    createAdapter: (context: BoxAdaptersContext) => {terminate(): void}
}

const MODULATOR_CASES: ReadonlyArray<ModulatorCase> = [
    {name: "lfo-modulator", kind: 0,
        createAdapter: context => new LfoModulatorBoxAdapter(context, boxes.lfoModulator)},
    {name: "steps-modulator", kind: 1,
        createAdapter: context => new StepsModulatorBoxAdapter(context, boxes.stepsModulator)},
    {name: "macro-modulator", kind: 2,
        createAdapter: context => new MacroModulatorBoxAdapter(context, boxes.macroModulator)},
    {name: "random-modulator", kind: 3,
        createAdapter: context => new RandomModulatorBoxAdapter(context, boxes.randomModulator)}
]

const ENGINE = path.resolve(__dirname, "../dist/wasm/engine.wasm")
// The shared table the engine imports, same reserve `core-wasm/src/boot.ts` boots it with.
const ENGINE_TABLE_RESERVE = 512

const loadEngine = (): (kind: number, key: number, unit: number) => number => {
    const module = new WebAssembly.Module(readFileSync(ENGINE))
    const memory = new WebAssembly.Memory({initial: 256})
    const table = new WebAssembly.Table({initial: ENGINE_TABLE_RESERVE, element: "anyfunc"})
    const exports = new WebAssembly.Instance(module, {
        env: {memory, __indirect_function_table: table, host_perf_now: () => 0}
    }).exports as unknown as {
        __wasm_call_ctors?: () => void
        map_modulator_parameter: (kind: number, key: number, unit: number) => number
    }
    exports.__wasm_call_ctors?.()
    expect(typeof exports.map_modulator_parameter, "engine.wasm misses map_modulator_parameter").toBe("function")
    return exports.map_modulator_parameter
}

const MODULATOR_KEY_SPACE = 32

describe("modulator param mapping parity (engine wasm vs TS BoxAdapter)", () => {
    for (const {name, kind, createAdapter} of MODULATOR_CASES) {
        it(name, () => {
            const map = loadEngine()
            const tsParameters = collectTsParameters(createAdapter)
            expect(tsParameters.length, `${name}: wraps at least one parameter`).toBeGreaterThan(0)
            for (const {path: keyPath, adapter} of tsParameters) {
                const key = Number(keyPath)
                const rust = map(kind, key, 0.5)
                expect(Number.isNaN(rust), `${name} [${keyPath}] '${adapter.name}' is not bound by the engine`).toBe(false)
                for (const unit of GRID) {
                    expectValue(map(kind, key, unit), adapter.valueMapping.y(unit), adapter.type,
                        `${name} [${keyPath}] '${adapter.name}' @ ${unit}`)
                }
            }
            // An engine-only key would carry no automation lane and no MIDI learn.
            const tsKeys = new Set(tsParameters.map(parameter => Number(parameter.path)))
            const engineOnly = Arrays.create(index => index, MODULATOR_KEY_SPACE)
                .filter(key => !tsKeys.has(key) && !Number.isNaN(map(kind, key, 0.5)))
            expect(engineOnly, `${name}: engine-bound field keys without a TS adapter parameter`).toEqual([])
        })
    }
})

describe("box constraints vs TS BoxAdapter value mappings", () => {
    for (const {name, createAdapter} of [...CASES, ...MODULATOR_CASES]) {
        it(name, () => {
            const mismatches = collectTsParameters(createAdapter).flatMap(({path, adapter}) => {
                const field = adapter.field
                if (!(field instanceof Float32Field)) {return []}
                const range = floatRange(field.constraints)
                if (!isDefined(range)) {return []}
                const min = adapter.valueMapping.y(0.0)
                const max = adapter.valueMapping.y(1.0)
                // A decibel mapping is open at the bottom (`y(0)` is silence), so only its top anchors the schema.
                const minAgrees = !Number.isFinite(min) || Math.abs(min - range.min) < 1e-6
                if (minAgrees && Math.abs(max - range.max) < 1e-6) {return []}
                return [`[${path}] '${adapter.name}': schema {${range.min}, ${range.max}} vs mapping {${min}, ${max}}`]
            })
            expect(mismatches, `${name}: schema constraints disagree with the adapter ValueMapping`).toEqual([])
        })
    }
})

// Both DSPs (VocoderDsp.bandCount, dsp::vocoder::set_band_count) silently ignore anything outside {8, 12, 16},
// so the schema must advertise that set instead of a plain range a headless writer would read as 8..16.
describe("vocoder band-count", () => {
    it("advertises its discrete values", () => {
        const bandCount = DeviceFields.typed(boxes.vocoder, "bandCount", Int32Field)
        expect(bandCount.constraints).toEqual({values: [8, 12, 16]})
        expect(bandCount.initValue).toBe(16)
    })
})

// EVERY parameter must survive EVERY wire the engine can send it. `ParamHandle::resolve_split` produces
// exactly two kinds — PARAM_KIND_UNIT while an automation curve covers the position, else the field's own
// primitive kind — each with or without a modulation sum (NaN = none). A device that resolves a parameter by
// matching `ParamValue` itself can miss the `Modulated` arm, and since the devices are built with
// `-Cpanic=immediate-abort` that panic reaches the studio as a bare "RuntimeError: unreachable" (Tidal's
// rate, #1). Modulation is UNCLAMPED on the wire, so the sweep drives it past both ends.
const PARAM_KIND_UNIT = 0
const PARAM_KIND_INT = 1
const PARAM_KIND_FLOAT = 2
const PARAM_KIND_BOOL = 3
const MODULATIONS = [NaN, -1.5, -0.25, 0.0, 0.25, 1.5]

const wireKind = (type: PrimitiveType): number => {
    if (type === PrimitiveType.Int32) {return PARAM_KIND_INT}
    if (type === PrimitiveType.Boolean) {return PARAM_KIND_BOOL}
    return PARAM_KIND_FLOAT
}

describe("every parameter accepts every wire the engine sends", () => {
    for (const {name, file, createAdapter} of CASES) {
        it(name, () => {
            const wasm = loadWasmDevice(file)
            const tsByPath = new Map(collectTsParameters(createAdapter)
                .map(parameter => [parameter.path, parameter]))
            for (const {id, path: keyPath} of wasm.parameters) {
                const ts = tsByPath.get(keyPath)
                if (!isDefined(ts)) {continue}
                const label = `${name} [${keyPath}] '${ts.adapter.name}'`
                for (const unit of GRID) {
                    const stored = ts.adapter.valueMapping.y(unit)
                    const real = typeof stored === "boolean" ? (stored ? 1.0 : 0.0) : stored as number
                    for (const modulation of MODULATIONS) {
                        // The automation wire (a covering curve): the 0..1 value tagged UNIT.
                        expect(() => wasm.push(id, PARAM_KIND_UNIT, unit, modulation),
                            `${label} unit=${unit} modulation=${modulation}`).not.toThrow()
                        // The storage wire: the field's REAL value with its own primitive kind.
                        expect(() => wasm.push(id, wireKind(ts.adapter.type), real, modulation),
                            `${label} stored=${real} modulation=${modulation}`).not.toThrow()
                    }
                }
            }
        })
    }
})

// The device modules with no TS-adapter parity case above. Cubed binds its (composite slot) parameters at
// init and gets the same wire sweep, with each parameter's primitive kind read off the box schema at the
// field path the device bound. The rest bind nothing to sweep: Zeitgeist and Soundfont take FIELD
// observations, not parameters (the studio offers neither automation nor modulation on them), and the
// scriptable three bind whatever their script header declares, forwarding every wire — `Modulated` included
// — straight to the script bridge (`abi::script_param`).
const EXTRA_CASES: ReadonlyArray<{name: string, file: string, uuid: UUID.Bytes}> = [
    {name: "cubed", file: "device_cubed.wasm", uuid: boxes.cubed.address.uuid},
    {name: "kessel", file: "device_kessel.wasm", uuid: boxes.kessel.address.uuid},
    {name: "wumms", file: "device_wumms.wasm", uuid: boxes.wumms.address.uuid},
    {name: "bernstein", file: "device_bernstein.wasm", uuid: boxes.bernstein.address.uuid},
    {name: "murmel", file: "device_murmel.wasm", uuid: boxes.murmel.address.uuid},
    {name: "didgeridoo", file: "device_didgeridoo.wasm", uuid: boxes.didgeridoo.address.uuid},
    {name: "handpan", file: "device_handpan.wasm", uuid: boxes.handpan.address.uuid},
    {name: "obertongesang", file: "device_obertongesang.wasm", uuid: boxes.obertongesang.address.uuid},
    {name: "zappel", file: "device_zappel.wasm", uuid: boxes.zappel.address.uuid},
    {name: "klangkreis", file: "device_klangkreis.wasm", uuid: boxes.klangkreis.address.uuid},
    {name: "knarz", file: "device_knarz.wasm", uuid: boxes.knarz.address.uuid},
    {name: "schnipsel", file: "device_schnipsel.wasm", uuid: boxes.schnipsel.address.uuid},
    {name: "korpus", file: "device_korpus.wasm", uuid: boxes.korpus.address.uuid},
    {name: "guitar", file: "device_guitar.wasm", uuid: boxes.guitar.address.uuid}
]

const PARAMETERLESS = [
    {name: "zeitgeist", file: "device_zeitgeist.wasm"},
    {name: "soundfont", file: "device_soundfont.wasm"},
    {name: "werkstatt", file: "device_werkstatt.wasm"},
    {name: "apparat", file: "device_apparat.wasm"},
    {name: "spielwerk", file: "device_spielwerk.wasm"}
]

const schemaWire = (uuid: UUID.Bytes, keyPath: string): Optional<{kind: number, values: ReadonlyArray<number>}> => {
    const keys = keyPath.split(",").map(key => parseInt(key))
    const vertex = boxes.boxGraph.findVertex(Address.compose(uuid, ...keys)).unwrapOrUndefined()
    if (vertex instanceof Float32Field) {
        const range = floatRange(vertex.constraints)
        return {kind: PARAM_KIND_FLOAT, values: isDefined(range)
            ? [range.min, vertex.initValue, range.max] : [vertex.initValue]}
    }
    if (vertex instanceof Int32Field) {
        const constraints = vertex.constraints
        const values = typeof constraints === "object" && "min" in constraints
            ? [constraints.min, constraints.max]
            : typeof constraints === "object" && "values" in constraints ? Array.from(constraints.values) : []
        return {kind: PARAM_KIND_INT, values: [vertex.initValue, ...values]}
    }
    if (vertex instanceof BooleanField) {return {kind: PARAM_KIND_BOOL, values: [0.0, 1.0]}}
    return undefined
}

describe("every parameter accepts every wire the engine sends (no adapter case)", () => {
    for (const {name, file, uuid} of EXTRA_CASES) {
        it(name, () => {
            const wasm = loadWasmDevice(file, false)
            expect(wasm.parameters.length, `${name}: binds no parameter at all`).toBeGreaterThan(0)
            for (const {id, path: keyPath} of wasm.parameters) {
                const wire = schemaWire(uuid, keyPath)
                expect(wire, `${name} [${keyPath}]: no primitive field at that path`).toBeDefined()
                if (!isDefined(wire)) {continue}
                for (const modulation of MODULATIONS) {
                    for (const unit of GRID) {
                        expect(() => wasm.push(id, PARAM_KIND_UNIT, unit, modulation),
                            `${name} [${keyPath}] unit=${unit} modulation=${modulation}`).not.toThrow()
                    }
                    for (const value of wire.values) {
                        expect(() => wasm.push(id, wire.kind, value, modulation),
                            `${name} [${keyPath}] stored=${value} modulation=${modulation}`).not.toThrow()
                    }
                }
            }
        })
    }
    for (const {name, file} of PARAMETERLESS) {
        it(`${name} binds no parameter of its own`, () =>
            expect(loadWasmDevice(file, false).parameters).toEqual([]))
    }
})
