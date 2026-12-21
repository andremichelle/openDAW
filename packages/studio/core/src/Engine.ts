import {
    int,
    Nullable,
    ObservableOption,
    ObservableValue,
    Observer,
    Option,
    Procedure,
    Subscription,
    Terminable,
    UUID
} from "@opendaw/lib-std"
import {AudioData, bpm, ppqn} from "@opendaw/lib-dsp"
import {ClipNotification, EnginePreferences, NoteSignal, SignalGraph, TransportAnchor, WclapGuiInfo, WclapGuiSize, WclapPanelInfo, WclapPluginInfo, WclapStatus} from "@opendaw/studio-adapters"
import {Project} from "./project"

export type RecordingStart = {readonly contextTime: number, readonly position: ppqn}
export type RecordingStop = {readonly contextTime: number}

export interface TransportLock extends Terminable {
    play(): void
    stop(reset?: boolean): void
    setPosition(position: ppqn): void
}

export interface Engine extends Terminable {
    play(): void
    stop(): void
    setPosition(position: ppqn): void
    /** @internal */
    prepareRecordingState(countIn: boolean): void
    /** @internal */
    stopRecording(): void
    isReady(): Promise<void>
    queryLoadingComplete(): Promise<boolean>
    stop(): void
    panic(): void
    sleep(): void
    wake(): void
    loadClickSound(index: 0 | 1, data: AudioData): void
    setFrozenAudio(uuid: UUID.Bytes, audioData: Nullable<AudioData>): void
    wclapOpenGui(uuid: UUID.Bytes): Promise<WclapGuiInfo>
    wclapCloseGui(uuid: UUID.Bytes): void
    wclapOpenPanel(uuid: UUID.Bytes, height: number): Promise<WclapPanelInfo>
    wclapResizeGui(uuid: UUID.Bytes, width: number, height: number): Promise<WclapGuiSize>
    wclapReceive(uuid: UUID.Bytes, bytes: ArrayBuffer): void
    wclapSaveState(uuid: UUID.Bytes): void
    wclapDescribe(url: string): Promise<ReadonlyArray<WclapPluginInfo>>
    wclapValueToText(uuid: UUID.Bytes, paramId: number, value: number): Promise<string>
    wclapTextToValue(uuid: UUID.Bytes, paramId: number, text: string): Promise<Nullable<number>>
    wclapRetry(url: string): void
    querySignalGraph(): Promise<SignalGraph>
    scriptMessage(uuid: UUID.Bytes, message: unknown): void
    // a local value for a device's plain field: never written to the box, not undoable, not synced
    overrideDeviceField(uuid: UUID.Bytes, key: int, value: boolean | number): void
    noteSignal(signal: NoteSignal): void
    /** @deprecated never notifies, read played notes with a NoteStreamReceiver bound to the audio unit's address */
    subscribeNotes(observer: Observer<NoteSignal>): Subscription
    /** where the transport started, jumped and stopped, in audio context time, as the engine rendered it */
    subscribeTransportAnchors(observer: Observer<ReadonlyArray<TransportAnchor>>): Subscription
    ignoreNoteRegion(uuid: UUID.Bytes): void
    suspendAutomation(uuid: UUID.Bytes): void
    scheduleClipPlay(clipIds: ReadonlyArray<UUID.Bytes>): void
    scheduleClipStop(trackIds: ReadonlyArray<UUID.Bytes>): void
    subscribeClipNotification(observer: Observer<ClipNotification>): Subscription
    subscribeDeviceMessage(uuid: string, listener: Procedure<string>): Subscription
    subscribeWclapStatus(uuid: string, listener: Procedure<WclapStatus>): Subscription
    registerMonitoringSource(uuid: UUID.Bytes, node: AudioNode, numChannels: 1 | 2, destinationNode: AudioNode): void
    unregisterMonitoringSource(uuid: UUID.Bytes): void

    get position(): ObservableValue<ppqn>
    get recordingStart(): ObservableOption<RecordingStart>
    get recordingStop(): Option<RecordingStop>
    get bpm(): ObservableValue<bpm>
    get isPlaying(): ObservableValue<boolean>
    get isRecording(): ObservableValue<boolean>
    get isCountingIn(): ObservableValue<boolean>
    get playbackTimestamp(): ObservableValue<ppqn>
    get countInBeatsRemaining(): ObservableValue<number>
    /** seconds the heard output lags the timeline through plugin delay compensation */
    get compensationLatency(): ObservableValue<number>
    /** true when a path needs more delay compensation than the 100 ms cap and stays unaligned */
    get compensationExceeded(): ObservableValue<boolean>
    get markerState(): ObservableValue<Nullable<[UUID.Bytes, int]>>
    get cpuLoad(): ObservableValue<number>
    get project(): Project
    get preferences(): EnginePreferences
    get perfBuffer(): Float32Array
    get perfIndex(): number
}