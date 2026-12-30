import {int, Nullable, Terminable, UUID} from "@opendaw/lib-std"
import {AudioData, PcmData, ppqn} from "@opendaw/lib-dsp"
import {ClipSequencingUpdates} from "./ClipNotifications"
import {NoteSignal} from "./NoteSignal"
import type {SoundfontBank} from "./soundfont/SoundfontBank"

export type MonitoringMapEntry = { uuid: UUID.Bytes, channels: ReadonlyArray<int> }

export type WclapBundleFile = { path: string, bytes: Uint8Array<ArrayBuffer> }
export type WclapBundle = { files: ReadonlyArray<WclapBundleFile> }
// uri "" = plugin not ready, width/height 0 = the plugin names no size
// aspectRatio 0 = free
export type WclapGuiInfo = { uri: string, width: number, height: number, resizable: boolean, aspectRatio: number }
// the size the plugin's clap.gui adjust_size accepted
export type WclapGuiSize = { width: number, height: number }
// the device panel page (opendaw.device-panel/1), uri "" = none, width 0 = the plugin names no width
export type WclapPanelInfo = { uri: string, width: number }
// one plugin of a bundle's factory, `features` as CLAP lists them ("instrument", "audio-effect", ...)
export type WclapPluginInfo = {
    clapId: string, name: string, vendor: string, description: string, features: ReadonlyArray<string>
}
// the engine's live processor graph, latencies and compensation delays in frames
export type SignalGraphNode = { id: int, label: string, owner: Nullable<UUID.Bytes>, latency: int, arrival: int }
// `data` false = the edge only orders the render (a sidechain tap)
export type SignalGraphEdge = { source: int, target: int, data: boolean, delay: int }
export type SignalGraph = {
    sampleRate: number, maxCompensation: int, nodes: ReadonlyArray<SignalGraphNode>, edges: ReadonlyArray<SignalGraphEdge>
}
// one clap_param_info of a loaded plugin, values in plain CLAP units, `flags` the clap_param_info_flags bits
export type WclapParamInfo = {
    id: number, name: string, module: string, min: number, max: number, defaultValue: number, value: number, flags: number
}
// one audio input port of a loaded plugin (clap.audio-ports), in port order
export type WclapAudioPort = { name: string, channels: number }
// inputs: the loaded plugin's audio input ports, empty until ready
// editor: once ready, whether the plugin offers a window of its own (clap.webview)
// panel: once ready, whether the plugin offers a device panel page (opendaw:device-panel + opendaw.device-panel/1)
export type WclapStatus = {
    state: "loading" | "ready" | "failed", message: string, inputs: ReadonlyArray<WclapAudioPort>, editor?: boolean,
    panel?: boolean, stateRefused?: boolean // the plugin runs, but did not take the state the project holds
}
// a build tried without an engine: the parameters it has after reading a state, and the state it saves then
export type WclapRehearsal = {
    readonly params: ReadonlyArray<WclapParamInfo>, readonly stateRefused: boolean, readonly saved: Uint8Array
}
// a parameter change the plugin reports (its GUI, a preset): 0 = value, 1 = gesture begin, 2 = gesture end
export type WclapParamGesture = 0 | 1 | 2
// what a plugin's state save carries: "own" a change outside its parameters (clap.state mark_dirty), an undo step of
// its own; "params" its parameter edits, it joins their step; "other" anything else (a load), it joins the next step
export type WclapSaveCause = "own" | "params" | "other"

export interface EngineCommands extends Terminable {
    play(): void
    stop(reset: boolean): void
    setPosition(position: ppqn): void
    /** @internal */
    prepareRecordingState(countIn: boolean, generation: int): void
    /** @internal */
    stopRecording(): void
    queryLoadingComplete(): Promise<boolean>
    // throws a test error while processing audio
    panic(): void
    noteSignal(signal: NoteSignal): void
    /** @internal */
    ignoreNoteRegion(uuid: UUID.Bytes): void
    /** @internal */
    suspendAutomation(uuid: UUID.Bytes): void
    scheduleClipPlay(clipIds: ReadonlyArray<UUID.Bytes>): void
    scheduleClipStop(trackIds: ReadonlyArray<UUID.Bytes>): void
    /** @internal */
    setupMIDI(port: MessagePort, buffer: SharedArrayBuffer): void
    loadClickSound(index: 0 | 1, data: AudioData): void
    setFrozenAudio(uuid: UUID.Bytes, audioData: Nullable<AudioData>): void
    /** @internal */
    updateMonitoringMap(map: ReadonlyArray<MonitoringMapEntry>): void
    // WCLAP webview relay
    wclapOpenGui(uuid: UUID.Bytes): Promise<WclapGuiInfo>
    wclapCloseGui(uuid: UUID.Bytes): void
    // a gui session like wclapOpenGui, closed with wclapCloseGui
    wclapOpenPanel(uuid: UUID.Bytes, height: number): Promise<WclapPanelInfo>
    wclapResizeGui(uuid: UUID.Bytes, width: number, height: number): Promise<WclapGuiSize>
    wclapReceive(uuid: UUID.Bytes, bytes: ArrayBuffer): void
    // save the plugin's state now (answered through EngineToClient.wclapState when it changed)
    wclapSaveState(uuid: UUID.Bytes): void
    // the plugins a bundle offers (fetches and instantiates the module once, cached per url)
    wclapDescribe(url: string): Promise<ReadonlyArray<WclapPluginInfo>>
    // the plugin's own text for a plain CLAP value, "" when it has none
    wclapValueToText(uuid: UUID.Bytes, paramId: number, value: number): Promise<string>
    // the plain CLAP value the plugin reads from a text, null when it cannot read it
    wclapTextToValue(uuid: UUID.Bytes, paramId: number, text: string): Promise<Nullable<number>>
    // loads every failed plugin of this url again (its bundle became available)
    wclapRetry(url: string): void
    querySignalGraph(): Promise<SignalGraph>
    // a script view's host.send(message): handed to the device's Processor.message() before its next process call
    scriptMessage(uuid: UUID.Bytes, message: unknown): void
    // a local value for a device's plain field: never written to the box, not undoable, not synced
    overrideDeviceField(uuid: UUID.Bytes, key: int, value: boolean | number): void
}

// a point on the transport timeline in audio context time: the transport started, jumped or stopped there
export type TransportAnchor = {
    readonly kind: "start" | "jump" | "stop"
    readonly contextTime: number
    readonly position: ppqn
    readonly recording: boolean
}

// a non-fatal engine event for the user: a sidechain closed a feedback loop, a device in one overflowed, or a WebCLAP wrote a non-finite sample
export type EngineNotice =
    | { readonly type: "sidechain-loop", readonly device: string, readonly source: string }
    | { readonly type: "non-finite", readonly device: string }
    | { readonly type: "plugin-non-finite", readonly device: string }
    | { readonly type: "model-rejected", readonly device: string }
    | { readonly type: "device-unavailable", readonly boxType: string, readonly reason: string }

export interface EngineToClient {
    log(message: string): void
    error(reason: unknown): void
    notice(notice: EngineNotice): void
    deviceMessage(uuid: string, message: string): void
    fetchAudio(uuid: UUID.Bytes): Promise<AudioData>
    // the sample in the format it is stored in, asked for instead of `fetchAudio` where it is answered
    fetchSample?(uuid: UUID.Bytes): Promise<PcmData>
    fetchSoundfont(uuid: UUID.Bytes): Promise<SoundfontBank.Bank>
    fetchNamWasm(): Promise<ArrayBuffer>
    fetchWclapBundle(url: string): Promise<WclapBundle>
    wclapSend(uuid: string, bytes: ArrayBuffer): void
    // url and clapId of the plugin instance that saved
    wclapState(uuid: string, bytes: ArrayBuffer, url: string, clapId: string, cause: WclapSaveCause): void
    // the loaded plugin's parameter list (once per load) and its own parameter changes
    wclapParams(uuid: string, params: ReadonlyArray<WclapParamInfo>): void
    wclapParam(uuid: string, paramId: number, value: number, gesture: WclapParamGesture): void
    // clap.param-hovered: the parameter under the pointer in the plugin's page, -1 when none
    wclapHovered(uuid: string, paramId: number): void
    // clap.gui request_resize: the plugin asks for another window size (logical pixels)
    wclapResizeGui(uuid: string, width: number, height: number): void
    // clap.gui request_show / request_hide: the plugin's page asks for its window
    wclapShowGui(uuid: string): void
    wclapHideGui(uuid: string): void
    wclapStatus(uuid: string, status: WclapStatus): void
    // the plugin's state changed, the host answers with `wclapSaveState` between render quanta
    wclapRequestSave(uuid: string): void
    notifyClipSequenceChanges(changes: ClipSequencingUpdates): void
    switchMarkerState(state: Nullable<[UUID.Bytes, int]>): void
    recordingStarted(contextTime: number, position: ppqn, generation: int): void
    transportAnchors(anchors: ReadonlyArray<TransportAnchor>): void
    ready(): void
}