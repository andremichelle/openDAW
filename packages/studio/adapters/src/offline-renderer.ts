import {ExportConfiguration} from "./EngineProcessorAttachment"
import {EngineSettings} from "./engine/EnginePreferencesSchema"

export interface OfflineEngineInitializeConfig {
    sampleRate: number
    numberOfChannels: number
    syncStreamBuffer: SharedArrayBuffer
    controlFlagsBuffer: SharedArrayBuffer
    project: ArrayBufferLike
    exportConfiguration?: ExportConfiguration
    playback: EngineSettings["playback"]
    variant?: Record<string, unknown> // extras for an alternative engine worker (e.g. the WASM artifacts url)
    fetchSample?: boolean // the host answers `EngineToClient.fetchSample`
}

export interface OfflineEngineRenderConfig {
    silenceThresholdDb?: number
    silenceDurationSeconds?: number
    minDurationSeconds?: number
    maxDurationSeconds?: number
}

export interface OfflineEngineProtocol {
    initialize(enginePort: MessagePort, config: OfflineEngineInitializeConfig): Promise<void>
    addModule(code: string): Promise<void>
    render(config: OfflineEngineRenderConfig): Promise<Float32Array[]>
    step(samples: number): Promise<Float32Array[]>
    stop(): void
}
