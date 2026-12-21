import {isDefined, Nullable, Optional} from "@opendaw/lib-std"
import type {CompositeSpec, EffectCompositeSpec, ExtraDevice} from "./engine-modules"
import type {EncodedBoxSchema} from "./device-linker"

// The structured-clonable extras the wasm engine processor receives as `processorOptions.variant`.
// The engine memory is NOT here: non-shared memories cannot be cloned, the processor creates its own.
export type WasmEngineAttachment = {
    engineModule: WebAssembly.Module
    deviceModules: ReadonlyArray<WebAssembly.Module>
    deviceBoxTypes: ReadonlyArray<string>
    composites: ReadonlyArray<CompositeSpec>
    effectComposites: ReadonlyArray<EffectCompositeSpec>
}

export const isWasmEngineAttachment = (variant: Optional<Record<string, unknown>>): variant is WasmEngineAttachment =>
    isDefined(variant) && variant.engineModule instanceof WebAssembly.Module && Array.isArray(variant.deviceModules)
    && Array.isArray(variant.deviceBoxTypes) && Array.isArray(variant.composites) && Array.isArray(variant.effectComposites)

// the extras the offline render worker receives as `config.variant`
export type WasmOfflineVariant = {
    wasmUrl: string
    extraDevices?: ReadonlyArray<ExtraDevice>
    jobWorkerUrl?: Nullable<string>
    pluginModules?: Record<string, string>
    pluginWorkers?: Record<string, ReadonlyArray<string>>
}

export const isWasmOfflineVariant = (variant: Optional<Record<string, unknown>>): variant is WasmOfflineVariant =>
    isDefined(variant) && typeof variant.wasmUrl === "string"

// main -> worklet: the SyncSource's transaction bytes (serialized on the main thread against the source
// graph's schema) for the engine's `apply_updates`, plus a checksum round-trip — the worklet compares the
// source graph's 32-byte checksum against the engine's rolling checksum (checksum_ptr) and rejects (after
// reporting through engineToClient.error) on divergence.
export interface WasmSyncProtocol {
    applyUpdates(bytes: ArrayBuffer): void
    checksum(bytes: Int8Array): Promise<void>
    // box schemas (lib-box SchemaEncoding) the engine must know before the boxes of their type arrive
    registerSchemas(schemas: ReadonlyArray<EncodedBoxSchema>): void
}

// worklet -> main: the compiled device module the engine met without a linked device, null when none realizes it
export interface WasmDeviceProtocol {
    fetchDevice(boxType: string): Promise<Nullable<WebAssembly.Module>>
    // worklet -> main: asks for worker `index` of the plugin realizing `boxType`, answered through WasmWorkerProtocol
    requestWorker(boxType: string, index: number): void
}

// main -> worklet: a port to a plugin worker (an audio worklet cannot create channels), or why there is none
export interface WasmWorkerProtocol {
    workerConnected(boxType: string, index: number, port: MessagePort): void
    workerFailed(boxType: string, index: number, reason: string): void
}

export const WASM_ENGINE_PROCESSOR_NAME = "engine-wasm-processor"
export const WASM_SYNC_CHANNEL = "engine-sync-bytes"
export const WASM_DEVICE_CHANNEL = "engine-device-modules"
export const WASM_WORKER_CHANNEL = "engine-device-workers"
