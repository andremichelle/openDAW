import {
    DefaultObservableValue,
    int,
    MutableObservableOption,
    Notifier,
    Nullable,
    ObservableOption,
    ObservableValue,
    Observer,
    Option,
    Procedure,
    panic,
    SortedSet,
    Subscription,
    Terminable,
    Terminator,
    UUID
} from "@opendaw/lib-std"
import {AudioData, bpm, ppqn} from "@opendaw/lib-dsp"
import {
    ClipNotification,
    EnginePreferences,
    EngineSettings,
    EngineSettingsSchema,
    NoteSignal,
    PreferencesFacade,
    SignalGraph,
    TransportAnchor,
    WclapGuiInfo,
    WclapPanelInfo,
    WclapGuiSize,
    WclapPluginInfo,
    WclapStatus
} from "@opendaw/studio-adapters"
import {AudioContexts} from "./AudioContexts"
import {Engine, RecordingStart, RecordingStop, TransportLock} from "./Engine"
import {EngineWorklet} from "./EngineWorklet"
import {MonitoringSource} from "./MonitoringRouter"
import {Project} from "./project"
import {Preferences} from "@opendaw/lib-fusion"

export class EngineFacade implements Engine {
    readonly #terminator: Terminator = new Terminator()
    readonly #lifecycle: Terminator = this.#terminator.own(new Terminator())
    readonly #playbackTimestamp: DefaultObservableValue<ppqn> = new DefaultObservableValue(0.0)
    readonly #countInBeatsRemaining: DefaultObservableValue<int> = new DefaultObservableValue(0)
    readonly #compensationLatency: DefaultObservableValue<number> = new DefaultObservableValue(0)
    readonly #compensationExceeded: DefaultObservableValue<boolean> = new DefaultObservableValue(false)
    readonly #position: DefaultObservableValue<ppqn> = new DefaultObservableValue(0.0)
    readonly #recordingStart: MutableObservableOption<RecordingStart> = new MutableObservableOption()
    readonly #bpm: DefaultObservableValue<bpm> = new DefaultObservableValue(12.0)
    readonly #isPlaying: DefaultObservableValue<boolean> = new DefaultObservableValue(false)
    readonly #isRecording: DefaultObservableValue<boolean> = new DefaultObservableValue(false)
    readonly #isCountingIn: DefaultObservableValue<boolean> = new DefaultObservableValue(false)
    readonly #markerState: DefaultObservableValue<Nullable<[UUID.Bytes, int]>> =
        new DefaultObservableValue<Nullable<[UUID.Bytes, int]>>(null)
    readonly #cpuLoad: DefaultObservableValue<number> = new DefaultObservableValue(0)
    readonly #transportAnchors: Notifier<ReadonlyArray<TransportAnchor>> = new Notifier()
    readonly #workletChanged: Notifier<void> = new Notifier()
    readonly #transportLocked: DefaultObservableValue<boolean> = new DefaultObservableValue(false)
    readonly #preferencesFacade: PreferencesFacade<EngineSettings>

    readonly #monitoringSources: SortedSet<UUID.Bytes, MonitoringSource>

    #worklet: Option<EngineWorklet> = Option.None

    constructor() {
        this.#preferencesFacade = Preferences.facade("engine-preferences", EngineSettingsSchema)
        this.#monitoringSources = UUID.newSet<MonitoringSource>(source => source.uuid)
    }

    setWorklet(worklet: EngineWorklet) {
        this.#worklet = Option.wrap(worklet)
        this.#preferencesFacade.setHost(worklet.preferences)
        this.#lifecycle.terminate()
        this.#lifecycle.ownAll(
            worklet.playbackTimestamp.catchupAndSubscribe(owner => this.#playbackTimestamp.setValue(owner.getValue())),
            worklet.countInBeatsRemaining.catchupAndSubscribe(owner => this.#countInBeatsRemaining.setValue(owner.getValue())),
            worklet.compensationLatency.catchupAndSubscribe(owner => this.#compensationLatency.setValue(owner.getValue())),
            worklet.compensationExceeded.catchupAndSubscribe(owner => this.#compensationExceeded.setValue(owner.getValue())),
            worklet.position.catchupAndSubscribe(owner => this.#position.setValue(owner.getValue())),
            worklet.recordingStart.catchupAndSubscribe(option => option.match({
                none: () => this.#recordingStart.clear(),
                some: start => this.#recordingStart.wrap(start)
            })),
            worklet.bpm.catchupAndSubscribe(owner => this.#bpm.setValue(owner.getValue())),
            worklet.isPlaying.catchupAndSubscribe(owner => this.#isPlaying.setValue(owner.getValue())),
            worklet.isRecording.catchupAndSubscribe(owner => this.#isRecording.setValue(owner.getValue())),
            worklet.isCountingIn.catchupAndSubscribe(owner => this.#isCountingIn.setValue(owner.getValue())),
            worklet.markerState.catchupAndSubscribe(owner => this.#markerState.setValue(owner.getValue())),
            worklet.cpuLoad.catchupAndSubscribe(owner => this.#cpuLoad.setValue(owner.getValue())),
            worklet.subscribeTransportAnchors(anchors => this.#transportAnchors.notify(anchors))
        )
        this.#monitoringSources.forEach(({uuid, sourceNode, numChannels, destinationNode}) =>
            worklet.registerMonitoringSource(uuid, sourceNode, numChannels, destinationNode))
        this.#workletChanged.notify()
    }

    // a new engine (first boot or a restart): local state sent to the old one, like `overrideDeviceField`, is gone
    subscribeWorkletChanged(observer: Observer<void>): Subscription {return this.#workletChanged.subscribe(observer)}

    get worklet(): Option<EngineWorklet> {return this.#worklet}

    assertWorklet(): void {this.#worklet.unwrap("No worklet available")}

    releaseWorklet(): void {
        this.#worklet.ifSome(worklet => worklet.terminate())
        this.#preferencesFacade.releaseHost()
        this.#lifecycle.terminate()
        this.#worklet = Option.None
    }

    // while locked only the lock drives the transport, every other caller is ignored
    lockTransport(): TransportLock {
        if (this.#transportLocked.getValue()) {return panic("Transport is already locked")}
        this.#transportLocked.setValue(true)
        const state = {active: true}
        const release = Terminable.create(() => {
            if (!state.active) {return}
            state.active = false
            this.#transportLocked.setValue(false)
        })
        return {
            play: () => {if (state.active) {this.#play()}},
            stop: (reset: boolean = false) => {if (state.active) {this.#stop(reset)}},
            setPosition: (position: ppqn) => {if (state.active) {this.#setPosition(position)}},
            terminate: () => release.terminate()
        }
    }

    get transportLocked(): ObservableValue<boolean> {return this.#transportLocked}

    play(): void {if (!this.#transportLocked.getValue()) {this.#play()}}
    stop(reset: boolean = false): void {if (!this.#transportLocked.getValue()) {this.#stop(reset)}}
    setPosition(position: ppqn): void {if (!this.#transportLocked.getValue()) {this.#setPosition(position)}}
    prepareRecordingState(countIn: boolean): void {
        if (this.#transportLocked.getValue()) {return}
        this.#worklet.ifSome(worklet => worklet.prepareRecordingState(countIn))
    }
    stopRecording(): void {this.#worklet.ifSome(worklet => worklet.stopRecording())}

    #play(): void {
        this.#worklet.ifSome(worklet => {
            const context = worklet.context as AudioContext
            if (context.state === "suspended") {
                AudioContexts.resume(context).then(resumed => {if (resumed) {worklet.play()}})
            } else {
                worklet.play()
            }
        })
    }
    #stop(reset: boolean): void {this.#worklet.ifSome(worklet => worklet.stop(reset))}
    #setPosition(position: ppqn): void {this.#worklet.ifSome(worklet => worklet.setPosition(position))}

    get position(): ObservableValue<ppqn> {return this.#position}
    get recordingStart(): ObservableOption<RecordingStart> {return this.#recordingStart}
    get recordingStop(): Option<RecordingStop> {return this.#worklet.flatMap(worklet => worklet.recordingStop)}
    get bpm(): ObservableValue<bpm> {return this.#bpm}
    get isPlaying(): ObservableValue<boolean> {return this.#isPlaying}
    get isRecording(): ObservableValue<boolean> {return this.#isRecording}
    get isCountingIn(): ObservableValue<boolean> {return this.#isCountingIn}
    get playbackTimestamp(): ObservableValue<ppqn> {return this.#playbackTimestamp}
    get countInBeatsRemaining(): ObservableValue<int> {return this.#countInBeatsRemaining}
    get compensationLatency(): ObservableValue<number> {return this.#compensationLatency}
    get compensationExceeded(): ObservableValue<boolean> {return this.#compensationExceeded}
    get markerState(): DefaultObservableValue<Nullable<[UUID.Bytes, int]>> {return this.#markerState}
    get cpuLoad(): ObservableValue<number> {return this.#cpuLoad}
    get project(): Project {return this.#worklet.unwrap("No worklet to get project").project}
    get sampleRate(): number {return this.#worklet.isEmpty() ? 44_100 : this.#worklet.unwrap().context.sampleRate}
    get preferences(): EnginePreferences {return this.#preferencesFacade}
    get perfBuffer(): Float32Array {return this.#worklet.mapOr(worklet => worklet.perfBuffer, new Float32Array(0))}
    get perfIndex(): number {return this.#worklet.mapOr(worklet => worklet.perfIndex, 0)}

    isReady(): Promise<void> {return this.#worklet.mapOr(worklet => worklet.isReady(), Promise.resolve())}
    queryLoadingComplete(): Promise<boolean> {
        return this.#worklet.mapOr(worklet => worklet.queryLoadingComplete(), Promise.resolve(false))
    }
    panic(): void {this.#worklet.ifSome(worklet => worklet.panic())}
    restart(): void {
        this.#worklet.ifSome(worklet => worklet.dispatchEvent(new ErrorEvent("error", {error: new Error("Restart requested")})))
    }
    sleep(): void {this.#worklet.ifSome(worklet => worklet.sleep())}
    wake(): void {this.#worklet.ifSome(worklet => worklet.wake())}
    loadClickSound(index: 0 | 1, data: AudioData): void {
        this.#worklet.ifSome(worklet => worklet.loadClickSound(index, data))
    }
    setFrozenAudio(uuid: UUID.Bytes, audioData: Nullable<AudioData>): void {
        this.#worklet.ifSome(worklet => worklet.setFrozenAudio(uuid, audioData))
    }
    wclapOpenGui(uuid: UUID.Bytes): Promise<WclapGuiInfo> {
        return this.#worklet.mapOr(worklet => worklet.wclapOpenGui(uuid), Promise.resolve({uri: "", width: 0, height: 0, resizable: false, aspectRatio: 0}))
    }
    wclapCloseGui(uuid: UUID.Bytes): void {this.#worklet.ifSome(worklet => worklet.wclapCloseGui(uuid))}
    wclapOpenPanel(uuid: UUID.Bytes, height: number): Promise<WclapPanelInfo> {
        return this.#worklet.mapOr(worklet => worklet.wclapOpenPanel(uuid, height), Promise.resolve({uri: "", width: 0}))
    }
    wclapResizeGui(uuid: UUID.Bytes, width: number, height: number): Promise<WclapGuiSize> {
        return this.#worklet.mapOr(worklet => worklet.wclapResizeGui(uuid, width, height), Promise.resolve({width, height}))
    }
    wclapReceive(uuid: UUID.Bytes, bytes: ArrayBuffer): void {
        this.#worklet.ifSome(worklet => worklet.wclapReceive(uuid, bytes))
    }
    wclapSaveState(uuid: UUID.Bytes): void {this.#worklet.ifSome(worklet => worklet.wclapSaveState(uuid))}
    wclapDescribe(url: string): Promise<ReadonlyArray<WclapPluginInfo>> {
        return this.#worklet.mapOr(worklet => worklet.wclapDescribe(url), Promise.resolve([]))
    }
    wclapValueToText(uuid: UUID.Bytes, paramId: number, value: number): Promise<string> {
        return this.#worklet.mapOr(worklet => worklet.wclapValueToText(uuid, paramId, value), Promise.resolve(""))
    }
    wclapTextToValue(uuid: UUID.Bytes, paramId: number, text: string): Promise<Nullable<number>> {
        return this.#worklet.mapOr(worklet => worklet.wclapTextToValue(uuid, paramId, text), Promise.resolve(null))
    }
    wclapRetry(url: string): void {this.#worklet.ifSome(worklet => worklet.wclapRetry(url))}
    scriptMessage(uuid: UUID.Bytes, message: unknown): void {this.#worklet.ifSome(worklet => worklet.scriptMessage(uuid, message))}
    overrideDeviceField(uuid: UUID.Bytes, key: int, value: boolean | number): void {
        this.#worklet.ifSome(worklet => worklet.overrideDeviceField(uuid, key, value))
    }
    querySignalGraph(): Promise<SignalGraph> {
        return this.#worklet.mapOr(worklet => worklet.querySignalGraph(), Promise.resolve({sampleRate: 0, maxCompensation: 0, nodes: [], edges: []}))
    }
    subscribeClipNotification(observer: Observer<ClipNotification>): Subscription {
        return this.#worklet.unwrap("No worklet to subscribeClipNotification").subscribeClipNotification(observer)
    }
    subscribeTransportAnchors(observer: Observer<ReadonlyArray<TransportAnchor>>): Subscription {
        return this.#transportAnchors.subscribe(observer)
    }
    /** @deprecated never notifies, read played notes with a NoteStreamReceiver bound to the audio unit's address */
    subscribeNotes(observer: Observer<NoteSignal>): Subscription {
        return this.#worklet.unwrap("No worklet to subscribeNotes").subscribeNotes(observer)
    }
    ignoreNoteRegion(uuid: UUID.Bytes): void {
        this.#worklet.unwrap("No worklet to ignoreNoteRegion").ignoreNoteRegion(uuid)
    }
    suspendAutomation(uuid: UUID.Bytes): void {
        this.#worklet.unwrap("No worklet to suspendAutomation").suspendAutomation(uuid)
    }
    noteSignal(signal: NoteSignal): void {
        this.#worklet.unwrap("No worklet to noteOn").noteSignal(signal)
    }
    scheduleClipPlay(clipIds: ReadonlyArray<UUID.Bytes>): void {
        if (this.#transportLocked.getValue()) {return}
        this.#worklet.unwrap("No worklet to scheduleClipPlay").scheduleClipPlay(clipIds)
    }
    scheduleClipStop(trackIds: ReadonlyArray<UUID.Bytes>): void {
        if (this.#transportLocked.getValue()) {return}
        this.#worklet.unwrap("No worklet to scheduleClipStop").scheduleClipStop(trackIds)
    }
    subscribeDeviceMessage(uuid: string, listener: Procedure<string>): Subscription {
        return this.#worklet.unwrap("No worklet to subscribeDeviceMessage").subscribeDeviceMessage(uuid, listener)
    }
    subscribeWclapStatus(uuid: string, listener: Procedure<WclapStatus>): Subscription {
        return this.#worklet.unwrap("No worklet to subscribeWclapStatus").subscribeWclapStatus(uuid, listener)
    }
    // kept to register them again with a new worklet after a restart
    registerMonitoringSource(uuid: UUID.Bytes, node: AudioNode, numChannels: 1 | 2, destinationNode: AudioNode): void {
        this.#monitoringSources.add({uuid, sourceNode: node, numChannels, destinationNode}, true)
        this.#worklet.ifSome(worklet => worklet.registerMonitoringSource(uuid, node, numChannels, destinationNode))
    }
    unregisterMonitoringSource(uuid: UUID.Bytes): void {
        this.#monitoringSources.removeByKeyIfExist(uuid)
        this.#worklet.ifSome(worklet => worklet.unregisterMonitoringSource(uuid))
    }

    terminate(): void {
        this.releaseWorklet()
        this.#terminator.terminate()
    }
}
