// the one device side-module linker of every host: dylink parse, allocation, env, relocations, table and registration
import type {EffectCompositeSpec} from "./engine-modules"
import {RefusedJobImports} from "./job-bridge"
import {isAbsent, isDefined, Optional} from "@opendaw/lib-std"
import {BoxSchema, PointerTypes, SchemaEncoding, SchemaRegistry} from "@opendaw/lib-box"

export const DEVICE_STACK_SIZE = 256 * 1024 // talc-allocated stack handed to each loaded device

// the largest stock module needs 220 KiB of data, 8 table slots and a state of 37 MiB
export const DEVICE_MEMORY_LIMIT = 16 << 20
export const DEVICE_TABLE_LIMIT = 4096
export const DEVICE_STATE_LIMIT = 256 << 20
const DEVICE_REFUSED = 0xFFFFFFFF // device_register refused the device

export type BridgeImports = Record<string, (...args: Array<number>) => number | void>

type Callable = (...args: Array<number>) => number
type Hook = (...args: Array<number>) => unknown

const isCallable = (value: unknown): value is Callable => typeof value === "function"

// the engine exports a device imports from `env`, extend it here when the engine gains a host export
const HOST_IMPORTS: ReadonlyArray<string> = [
    "host_pull_events", "host_pulse_to_offset", "host_block_at",
    "host_bind_parameter", "host_bind_broadcast", "host_broadcast_ptr", "host_broadcast_active",
    "host_update_parameters", "host_parameter_at", "host_first_update_position", "host_next_update_position",
    "host_resolve_sample", "host_observe_sample", "host_observe_transposed_sample",
    "host_resolve_soundfont", "host_observe_soundfont",
    "host_observe_field", "host_observe_target_string", "host_observe_table",
    "host_bind_sidechain", "host_resolve_input", "host_self_uuid", "host_panic",
    "host_base_frequency", "host_bar_at", "host_harmony_at", "host_set_latency",
    "host_observe_groove", "host_groove_warp", "host_groove_unwarp", "host_loop_area"
]

// the device exports the linker touches, `state_size` takes the sample rate
export type DeviceExports = {
    process?: (descPtr: number) => void
    process_events?: (from: number, to: number, flags: number, statePtr: number, outPtr: number, max: number) => number
    state_size: (sampleRate: number) => number
    kind: () => number
    init?: (statePtr: number, sampleRate: number) => void
    parameter_changed?: (statePtr: number, id: number, kind: number, value: number, modulation: number) => void
    field_changed?: (statePtr: number, id: number, kind: number, bits: number, len: number) => void
    sample_changed?: (statePtr: number, id: number, handle: number, present: number) => void
    soundfont_changed?: (statePtr: number, id: number, handle: number, present: number) => void
    reset?: (statePtr: number) => void
    release_all?: (statePtr: number, position: number, outPtr: number, max: number) => number
    // fires once when the instance dies, releases what it holds outside its state block
    terminate?: (statePtr: number) => void
    midi_effects_field?: () => number
    audio_effects_field?: () => number
    observe_param_collection_field?: () => number
    observe_sample_collection_field?: () => number
    observe_sidechain_collection_field?: () => number
    observe_record_collection_field?: () => number
    observe_buffer_collection_field?: () => number
    data_changed?: (statePtr: number, collection: number, ptr: number, records: number, fields: number) => void
    table_changed?: (statePtr: number, id: number, ptr: number, rows: number, columns: number) => void
    __wasm_apply_data_relocs?: () => void
    __wasm_call_ctors?: () => void
}

// The engine exports the LINKER calls (each loader's own EngineExports type is a superset).
export type LinkerEngine = {
    device_alloc: (size: number) => number
    device_register: (processIndex: number, stateSize: number, kind: number, initIndex: number,
                      parameterChangedIndex: number, fieldChangedIndex: number, sampleChangedIndex: number,
                      soundfontChangedIndex: number, resetIndex: number, terminateIndex: number, midiEffectsField: number,
                      audioEffectsField: number, paramCollectionField: number, sampleCollectionField: number) => number
    device_set_box_type: (deviceId: number, nameLen: number) => void
    device_set_sidechain_collection_field: (deviceId: number, field: number) => void
    device_set_release_all: (deviceId: number, releaseAllIndex: number) => void
    device_set_record_collection: (deviceId: number, recordField: number, bufferField: number, dataChangedIndex: number) => void
    device_set_table_changed: (deviceId: number, tableChangedIndex: number) => void
    composite_register: (nameLen: number, childrenField: number, indexKey: number, excludeKey: number,
                         cellInstrumentField: number, cellMidiField: number, cellAudioField: number,
                         childEnabledKey: number, childMuteKey: number, childSoloKey: number,
                         childVolumeKey: number, childPanKey: number, cellKeyKey: number) => void
    effect_composite_register: (nameLen: number, kind: number, distributor: number, entriesField: number,
                                indexKey: number, chainField: number, labelKey: number, gainKey: number,
                                panKey: number, muteKey: number, soloKey: number, sendKey: number, dryKey: number,
                                wetKey: number, inputTapField: number, crossover1Key: number, crossover2Key: number,
                                crossover3Key: number) => void
    box_schema_register: (len: number) => number
    box_placeholder_register: (len: number) => number
    input_reserve: (len: number) => number
}

export type CompositeRegistration = {
    boxType: string, childrenField: number, indexKey: number, excludeKey: number,
    cellInstrumentField: number, cellMidiField: number, cellAudioField: number,
    childEnabledKey: number, childMuteKey: number, childSoloKey: number,
    childVolumeKey: number, childPanKey: number, cellKeyKey: number
}

const readVarU32 = (bytes: Uint8Array, pos: number): [number, number] => {
    let result = 0, shift = 0, cursor = pos
    for (; ;) {
        const byte = bytes[cursor++]
        result |= (byte & 0x7f) << shift
        if ((byte & 0x80) === 0) {break}
        shift += 7
    }
    return [result >>> 0, cursor]
}

// Read a PIC side module's memory/table requirements from its `dylink.0` custom section.
export const parseDylink = (module: WebAssembly.Module): {memorySize: number, tableSize: number} => {
    const sections = WebAssembly.Module.customSections(module, "dylink.0")
    if (sections.length === 0) {return {memorySize: 0, tableSize: 0}}
    const bytes = new Uint8Array(sections[0])
    let pos = 0
    while (pos < bytes.length) {
        const type = bytes[pos++]
        const [size, afterSize] = readVarU32(bytes, pos)
        if (type === 1) {
            const [memorySize, afterMem] = readVarU32(bytes, afterSize)
            const [, afterAlign] = readVarU32(bytes, afterMem)
            const [tableSize] = readVarU32(bytes, afterAlign)
            return {memorySize, tableSize}
        }
        pos = afterSize + size
    }
    return {memorySize: 0, tableSize: 0}
}

// Write an ASCII box-type name into the engine's input scratch (no TextEncoder in the worklet scope).
export const writeName = (engine: Pick<LinkerEngine, "input_reserve">, memory: WebAssembly.Memory, name: string): number => {
    const length = name.length
    const pointer = engine.input_reserve(length)
    const bytes = new Uint8Array(memory.buffer, pointer, length)
    for (let index = 0; index < length; index++) {bytes[index] = name.charCodeAt(index) & 0xff}
    return length
}

const readExport = (exports: WebAssembly.Exports, name: string, arity: number): Optional<Callable> => {
    const value = exports[name]
    if (isAbsent(value)) {return undefined}
    if (!isCallable(value) || value.length !== arity) {
        throw new Error(`the device export '${name}' is no function of ${arity} arguments`)
    }
    return value
}

const readRequired = (exports: WebAssembly.Exports, name: string, arity: number): Callable => {
    const value = readExport(exports, name, arity)
    if (isAbsent(value)) {throw new Error(`the device exports no '${name}'`)}
    return value
}

// the exports of a device instance, checked for the arity the engine calls them with
const readDevice = (exports: WebAssembly.Exports): DeviceExports => ({
    process: readExport(exports, "process", 1),
    process_events: readExport(exports, "process_events", 6),
    state_size: readRequired(exports, "state_size", 1),
    kind: readRequired(exports, "kind", 0),
    init: readExport(exports, "init", 2),
    parameter_changed: readExport(exports, "parameter_changed", 5),
    field_changed: readExport(exports, "field_changed", 5),
    sample_changed: readExport(exports, "sample_changed", 4),
    soundfont_changed: readExport(exports, "soundfont_changed", 4),
    reset: readExport(exports, "reset", 1),
    release_all: readExport(exports, "release_all", 4),
    terminate: readExport(exports, "terminate", 1),
    midi_effects_field: readExport(exports, "midi_effects_field", 0),
    audio_effects_field: readExport(exports, "audio_effects_field", 0),
    observe_param_collection_field: readExport(exports, "observe_param_collection_field", 0),
    observe_sample_collection_field: readExport(exports, "observe_sample_collection_field", 0),
    observe_sidechain_collection_field: readExport(exports, "observe_sidechain_collection_field", 0),
    observe_record_collection_field: readExport(exports, "observe_record_collection_field", 0),
    observe_buffer_collection_field: readExport(exports, "observe_buffer_collection_field", 0),
    data_changed: readExport(exports, "data_changed", 5),
    table_changed: readExport(exports, "table_changed", 5),
    __wasm_apply_data_relocs: readExport(exports, "__wasm_apply_data_relocs", 0),
    __wasm_call_ctors: readExport(exports, "__wasm_call_ctors", 0)
})

const hostExport = (engine: Readonly<Record<string, unknown>>, name: string): Callable => {
    const value = engine[name]
    if (!isCallable(value)) {throw new Error(`engine is missing the device host export '${name}'`)}
    return value
}

// links one device side module into the engine, throws before registering it when the module is unfit
export const linkDevice = (engine: LinkerEngine, memory: WebAssembly.Memory, table: WebAssembly.Table,
                           module: WebAssembly.Module, boxType: string, sampleRate: number,
                           bridgeImports: BridgeImports): void => {
    const {memorySize, tableSize} = parseDylink(module)
    if (memorySize > DEVICE_MEMORY_LIMIT || tableSize > DEVICE_TABLE_LIMIT) {
        throw new Error(`device '${boxType}' asks for ${memorySize} bytes and ${tableSize} table slots`)
    }
    const memoryBase = engine.device_alloc(memorySize)
    if (memoryBase === 0) {throw new Error(`no memory for device '${boxType}'`)}
    const tableBase = tableSize > 0 ? table.grow(tableSize) : table.length
    const stackBase = engine.device_alloc(DEVICE_STACK_SIZE)
    if (stackBase === 0) {throw new Error(`no stack for device '${boxType}'`)}
    const env: WebAssembly.ModuleImports = {
        memory, __indirect_function_table: table,
        __memory_base: new WebAssembly.Global({value: "i32", mutable: false}, memoryBase),
        __table_base: new WebAssembly.Global({value: "i32", mutable: false}, tableBase),
        __stack_pointer: new WebAssembly.Global({value: "i32", mutable: true}, stackBase + DEVICE_STACK_SIZE)
    }
    HOST_IMPORTS.forEach(name => env[name] = hostExport(engine, name))
    Object.assign(env, RefusedJobImports, bridgeImports)
    const device = readDevice(new WebAssembly.Instance(module, {env}).exports)
    device.__wasm_apply_data_relocs?.()
    device.__wasm_call_ctors?.()
    const process = device.process_events ?? device.process
    if (isAbsent(process)) {throw new Error(`device '${boxType}' exports neither 'process' nor 'process_events'`)}
    const stateSize = device.state_size(sampleRate) >>> 0
    if (stateSize > DEVICE_STATE_LIMIT) {throw new Error(`device '${boxType}' asks for a state of ${stateSize} bytes`)}
    const kind = device.kind()
    // 0 means none, device slots are grown above the engine's own functions
    const installOptional = (fn: Optional<Hook>): number => {
        if (isAbsent(fn)) {return 0}
        const index = table.grow(1)
        table.set(index, fn)
        return index
    }
    const processIndex = table.grow(1)
    table.set(processIndex, process)
    const deviceId = engine.device_register(
        processIndex, stateSize, kind,
        installOptional(device.init), installOptional(device.parameter_changed),
        installOptional(device.field_changed), installOptional(device.sample_changed),
        installOptional(device.soundfont_changed), installOptional(device.reset), installOptional(device.terminate),
        device.midi_effects_field?.() ?? 0, device.audio_effects_field?.() ?? 0,
        device.observe_param_collection_field?.() ?? 0, device.observe_sample_collection_field?.() ?? 0)
    if ((deviceId >>> 0) === DEVICE_REFUSED) {throw new Error(`the engine refused device '${boxType}'`)}
    engine.device_set_box_type(deviceId, writeName(engine, memory, boxType))
    if (isDefined(device.release_all)) {engine.device_set_release_all(deviceId, installOptional(device.release_all))}
    if (isDefined(device.table_changed)) {engine.device_set_table_changed(deviceId, installOptional(device.table_changed))}
    const sidechainField = device.observe_sidechain_collection_field?.() ?? 0
    if (sidechainField !== 0) {engine.device_set_sidechain_collection_field(deviceId, sidechainField)}
    const recordField = device.observe_record_collection_field?.() ?? 0
    const bufferField = device.observe_buffer_collection_field?.() ?? 0
    if (recordField !== 0 || bufferField !== 0) {
        engine.device_set_record_collection(deviceId, recordField, bufferField, installOptional(device.data_changed))
    }
}

// the engine functions a schema registration uses
export type SchemaEngine = Pick<LinkerEngine, "input_reserve" | "box_schema_register" | "box_placeholder_register">

// a box schema for the engine, a placeholder holds the known fields of a missing plugin and gives way to its schema
export type EncodedBoxSchema = { bytes: ArrayBuffer, placeholder: boolean }

// a schema that is not the registered schema of its name holds the known fields of a missing plugin
export const isPlaceholderSchema = (schema: BoxSchema<PointerTypes>): boolean =>
    SchemaRegistry.find(schema.class.name).mapOr(known => known !== schema, true)

// Register a plugin's box schema in the engine before the first box of its type arrives.
export const registerBoxSchema = (engine: SchemaEngine, memory: WebAssembly.Memory,
                                  schema: BoxSchema<PointerTypes>, placeholder: boolean = false): void =>
    registerEncodedBoxSchema(engine, memory, SchemaEncoding.encode(schema), placeholder)

export const registerEncodedBoxSchema = (engine: SchemaEngine, memory: WebAssembly.Memory, encoded: ArrayBufferLike,
                                         placeholder: boolean = false): void => {
    const bytes = new Uint8Array(encoded)
    const pointer = engine.input_reserve(bytes.length)
    new Uint8Array(memory.buffer, pointer, bytes.length).set(bytes)
    const result = placeholder ? engine.box_placeholder_register(bytes.length) : engine.box_schema_register(bytes.length)
    if (result !== 0) {
        throw new Error(`box schema refused (${result === 2 ? "known with other fields" : "unreadable"})`)
    }
}

// a composite box type hosts a child collection of its own instruments, each child a normal device
export const registerComposite = (engine: LinkerEngine, memory: WebAssembly.Memory, spec: CompositeRegistration): void => {
    engine.composite_register(writeName(engine, memory, spec.boxType), spec.childrenField, spec.indexKey,
        spec.excludeKey, spec.cellInstrumentField, spec.cellMidiField, spec.cellAudioField, spec.childEnabledKey,
        spec.childMuteKey, spec.childSoloKey, spec.childVolumeKey, spec.childPanKey, spec.cellKeyKey)
}

// an effect composite box type is a parallel fx or midi stack, the engine realizes its entries itself
export const registerEffectComposite = (engine: LinkerEngine, memory: WebAssembly.Memory,
                                        spec: EffectCompositeSpec): void => {
    engine.effect_composite_register(writeName(engine, memory, spec.boxType), spec.kind, spec.distributor,
        spec.entriesField, spec.indexKey, spec.chainField, spec.labelKey, spec.gainKey, spec.panKey,
        spec.muteKey, spec.soloKey, spec.sendKey, spec.dryKey, spec.wetKey, spec.inputTapField,
        spec.crossoverKeys[0], spec.crossoverKeys[1], spec.crossoverKeys[2])
}
