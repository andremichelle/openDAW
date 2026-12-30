import {
    Arrays,
    DefaultObservableValue,
    Func,
    int,
    isDefined,
    isNull,
    MutableObservableOption,
    MutableObservableValue,
    Notifier,
    Nullable,
    ObservableOption,
    ObservableValue,
    Observer,
    Option,
    Procedure,
    RuntimeNotifier,
    SetMultimap,
    Subscription,
    SyncStream,
    Terminator,
    UUID
} from "@opendaw/lib-std"
import {AudioData, AudioInfo, bpm, PcmData, ppqn, RenderQuantum} from "@opendaw/lib-dsp"
import {Communicator, Messenger} from "@opendaw/lib-runtime"
import {
    ClipNotification,
    ClipSequencingUpdates,
    DeviceBoxUtils,
    EngineCommands,
    EngineNotice,
    EngineProcessorAttachment,
    EngineSettings,
    EngineSettingsSchema,
    EngineState,
    EngineStateSchema,
    EngineToClient,
    ExportConfiguration,
    LabeledAudioOutput,
    MonitoringMapEntry,
    NoteSignal,
    PERF_BUFFER_SIZE,
    PluginCatalogue,
    PreferencesHost,
    ProcessorOptions,
    SampleLoader,
    SignalGraph,
    SoundfontBank,
    TransportAnchor,
    WclapBundle,
    WclapParamGesture,
    WclapParamInfo,
    WclapSaveCause,
    WclapGuiInfo,
    WclapPanelInfo,
    WclapGuiSize,
    WclapPluginInfo,
    WclapStatus
} from "@opendaw/studio-adapters"
import {SyncSource} from "@opendaw/lib-box"
import {AnimationFrame} from "@opendaw/lib-dom"
import {BoxIO} from "@opendaw/studio-boxes"
import {Engine, RecordingStart, RecordingStop} from "./Engine"
import {EngineVariant, EngineWorkletVariant, FrozenAudioWriter, SampleLoadEvent} from "./EngineVariant"
import {MAX_MONITORING_CHANNELS, MonitoringRouter} from "./MonitoringRouter"
import {Project} from "./project"
import {MIDIReceiver} from "./midi"
import {HRClockWorker} from "./HRClockWorker"
import {WclapBundles, WclapFailures, WclapGuis, WclapParameters, WclapStates} from "./wclap"
import {NamWasm} from "./NamWasm"

export class EngineWorklet extends AudioWorkletNode implements Engine {
    static ID: int = 0 | 0

    readonly id = EngineWorklet.ID++

    readonly #terminator: Terminator = new Terminator()

    readonly #project: Project
    readonly #playbackTimestamp: DefaultObservableValue<ppqn> = new DefaultObservableValue(0.0)
    readonly #position: DefaultObservableValue<ppqn> = new DefaultObservableValue(0.0)
    readonly #bpm: DefaultObservableValue<bpm> = new DefaultObservableValue(120.0)
    readonly #isPlaying: DefaultObservableValue<boolean> = new DefaultObservableValue(false)
    readonly #isRecording: DefaultObservableValue<boolean> = new DefaultObservableValue(false)
    readonly #isCountingIn: DefaultObservableValue<boolean> = new DefaultObservableValue(false)
    readonly #countInBeatsRemaining: DefaultObservableValue<int> = new DefaultObservableValue(0)
    readonly #compensationLatency: DefaultObservableValue<number> = new DefaultObservableValue(0)
    readonly #compensationExceeded: DefaultObservableValue<boolean> = new DefaultObservableValue(false)
    readonly #preferences: PreferencesHost<EngineSettings>
    readonly #markerState: DefaultObservableValue<Nullable<[UUID.Bytes, int]>> =
        new DefaultObservableValue<Nullable<[UUID.Bytes, int]>>(null)
    readonly #cpuLoad: DefaultObservableValue<number> = new DefaultObservableValue(0)
    readonly #recordingStart: MutableObservableOption<RecordingStart> = new MutableObservableOption()
    #recordingStop: Option<RecordingStop> = Option.None
    #recordingGeneration: int = 0
    readonly #controlFlags: Int32Array<SharedArrayBuffer>
    readonly #notifyClipNotification: Notifier<ClipNotification>
    readonly #notifyNoteSignals: Notifier<NoteSignal>
    readonly #notifyTransportAnchors: Notifier<ReadonlyArray<TransportAnchor>>
    readonly #playingClips: Array<UUID.Bytes>
    readonly #deviceMessageListeners: SetMultimap<string, Procedure<string>> = new SetMultimap()
    readonly #wclapStatusListeners: SetMultimap<string, Procedure<WclapStatus>> = new SetMultimap()
    readonly #wclapStatus = new Map<string, WclapStatus>()
    readonly #commands: EngineCommands
    readonly #frozenAudioWriter: Nullable<FrozenAudioWriter>
    readonly #isReady: Promise<void>

    #perfBuffer: Float32Array = new Float32Array(0)
    #perfIndex: int = 0
    #lastPerfReadIndex: int = 0
    #consecutiveOverloadCount: int = 0
    #lastCpuLoadUpdate: number = 0
    #maxMsSinceLastUpdate: number = 0
    #monitoringRouter: Nullable<MonitoringRouter> = null

    constructor(context: BaseAudioContext,
                project: Project,
                exportConfiguration?: ExportConfiguration,
                options?: ProcessorOptions) {
        const numberOfChannels = ExportConfiguration.countStems(Option.wrap(exportConfiguration)) * 2
        const budgetMs = (RenderQuantum / context.sampleRate) * 1000
        const reader = SyncStream.reader<EngineState>(EngineStateSchema(), state => {
            this.#isPlaying.setValue(state.isPlaying)
            const {recordingStopTime} = state
            if (this.#recordingStop.mapOr(stop => stop.contextTime !== recordingStopTime, true)) {
                this.#recordingStop = Number.isFinite(recordingStopTime)
                    ? Option.wrap({contextTime: recordingStopTime}) : Option.None
            }
            this.#isRecording.setValue(state.isRecording)
            this.#isCountingIn.setValue(state.isCountingIn)
            this.#countInBeatsRemaining.setValue(state.countInBeatsRemaining)
            this.#compensationLatency.setValue(state.compensationLatency)
            this.#compensationExceeded.setValue(state.compensationExceeded)
            this.#playbackTimestamp.setValue(state.playbackTimestamp)
            this.#bpm.setValue(state.bpm)
            this.#perfBuffer = state.perfBuffer
            this.#perfIndex = state.perfIndex
            this.#updateCpuLoad(budgetMs, project)
            this.#position.setValue(state.position) // This must be the last to handle the state values before
        })

        const controlFlagsSAB = new SharedArrayBuffer(4) // 4 bytes minimum
        // The engine is ALWAYS the installed variant (the wasm engine). There is no built-in fallback
        // processor to drop to, so an absent provider is a boot error rather than a silent downgrade.
        const variant: EngineWorkletVariant = EngineVariant.current()

        super(context, variant.processorName, {
                numberOfInputs: 1,
                numberOfOutputs: 2,
                outputChannelCount: [numberOfChannels, MAX_MONITORING_CHANNELS],
                processorOptions: {
                    syncStreamBuffer: reader.buffer,
                    controlFlagsBuffer: controlFlagsSAB,
                    hrClockBuffer: HRClockWorker.get().sab,
                    project: project.toArrayBuffer(),
                    exportConfiguration,
                    options,
                    variant: variant.attachment,
                    fetchSample: true
                } satisfies EngineProcessorAttachment
            }
        )

        const {resolve, promise: isReady} = Promise.withResolvers<void>()
        const messenger = Messenger.for(this.port, "engine worklet (main side)")
        this.#project = project
        this.#isReady = isReady
        this.#notifyClipNotification = this.#terminator.own(new Notifier<ClipNotification>())
        this.#notifyNoteSignals = this.#terminator.own(new Notifier<NoteSignal>())
        this.#notifyTransportAnchors = this.#terminator.own(new Notifier<ReadonlyArray<TransportAnchor>>())
        this.#playingClips = []
        this.#controlFlags = new Int32Array(controlFlagsSAB)
        this.#commands = this.#terminator.own(
            Communicator.sender<EngineCommands>(messenger.channel("engine-commands"),
                dispatcher => new class implements EngineCommands {
                    play(): void {dispatcher.dispatchAndForget(this.play)}
                    stop(reset: boolean): void {dispatcher.dispatchAndForget(this.stop, reset)}
                    setPosition(position: number): void {dispatcher.dispatchAndForget(this.setPosition, position)}
                    prepareRecordingState(countIn: boolean, generation: int) {
                        dispatcher.dispatchAndForget(this.prepareRecordingState, countIn, generation)
                    }
                    stopRecording() {dispatcher.dispatchAndForget(this.stopRecording)}
                    queryLoadingComplete(): Promise<boolean> {
                        return dispatcher.dispatchAndReturn(this.queryLoadingComplete)
                    }
                    panic(): void {dispatcher.dispatchAndForget(this.panic)}
                    sleep(): void {dispatcher.dispatchAndForget(this.sleep)}
                    wake(): void {dispatcher.dispatchAndForget(this.wake)}
                    loadClickSound(index: 0 | 1, data: AudioData): void {
                        dispatcher.dispatchAndForget(this.loadClickSound, index, data)
                    }
                    setFrozenAudio(uuid: UUID.Bytes, audioData: Nullable<AudioData>): void {
                        dispatcher.dispatchAndForget(this.setFrozenAudio, uuid, audioData)
                    }
                    noteSignal(signal: NoteSignal): void {dispatcher.dispatchAndForget(this.noteSignal, signal)}
                    ignoreNoteRegion(uuid: UUID.Bytes): void {
                        dispatcher.dispatchAndForget(this.ignoreNoteRegion, uuid)
                    }
                    suspendAutomation(uuid: UUID.Bytes): void {
                        dispatcher.dispatchAndForget(this.suspendAutomation, uuid)
                    }
                    scheduleClipPlay(clipIds: ReadonlyArray<UUID.Bytes>): void {
                        dispatcher.dispatchAndForget(this.scheduleClipPlay, clipIds)
                    }
                    scheduleClipStop(trackIds: ReadonlyArray<UUID.Bytes>): void {
                        dispatcher.dispatchAndForget(this.scheduleClipStop, trackIds)
                    }
                    setupMIDI(port: MessagePort, buffer: SharedArrayBuffer) {
                        dispatcher.dispatchAndForget(this.setupMIDI, port, buffer)
                    }
                    updateMonitoringMap(map: ReadonlyArray<MonitoringMapEntry>): void {
                        dispatcher.dispatchAndForget(this.updateMonitoringMap, map)
                    }
                    wclapOpenGui(uuid: UUID.Bytes): Promise<WclapGuiInfo> {return dispatcher.dispatchAndReturn(this.wclapOpenGui, uuid)}
                    wclapCloseGui(uuid: UUID.Bytes): void {dispatcher.dispatchAndForget(this.wclapCloseGui, uuid)}
                    wclapOpenPanel(uuid: UUID.Bytes, height: number): Promise<WclapPanelInfo> {
                        return dispatcher.dispatchAndReturn(this.wclapOpenPanel, uuid, height)
                    }
                    wclapResizeGui(uuid: UUID.Bytes, width: number, height: number): Promise<WclapGuiSize> {
                        return dispatcher.dispatchAndReturn(this.wclapResizeGui, uuid, width, height)
                    }
                    wclapReceive(uuid: UUID.Bytes, bytes: ArrayBuffer): void {
                        dispatcher.dispatchAndForget(this.wclapReceive, uuid, bytes)
                    }
                    wclapSaveState(uuid: UUID.Bytes): void {dispatcher.dispatchAndForget(this.wclapSaveState, uuid)}
                    wclapDescribe(url: string): Promise<ReadonlyArray<WclapPluginInfo>> {
                        return dispatcher.dispatchAndReturn(this.wclapDescribe, url)
                    }
                    wclapValueToText(uuid: UUID.Bytes, paramId: number, value: number): Promise<string> {
                        return dispatcher.dispatchAndReturn(this.wclapValueToText, uuid, paramId, value)
                    }
                    wclapTextToValue(uuid: UUID.Bytes, paramId: number, text: string): Promise<Nullable<number>> {
                        return dispatcher.dispatchAndReturn(this.wclapTextToValue, uuid, paramId, text)
                    }
                    wclapRetry(url: string): void {dispatcher.dispatchAndForget(this.wclapRetry, url)}
                    scriptMessage(uuid: UUID.Bytes, message: unknown): void {dispatcher.dispatchAndForget(this.scriptMessage, uuid, message)}
                    overrideDeviceField(uuid: UUID.Bytes, key: int, value: boolean | number): void {
                        dispatcher.dispatchAndForget(this.overrideDeviceField, uuid, key, value)
                    }
                    querySignalGraph(): Promise<SignalGraph> {return dispatcher.dispatchAndReturn(this.querySignalGraph)}
                    terminate(): void {dispatcher.dispatchAndForget(this.terminate)}
                }))
        this.#frozenAudioWriter = isDefined(variant.connectFrozenAudio)
            ? variant.connectFrozenAudio(messenger) : null
        this.#monitoringRouter = this.#terminator.own(new MonitoringRouter(this, this.#commands))

        const {port, sab} =
            this.#terminator.own(MIDIReceiver.create(
                MIDIReceiver.outputClock(context, () => this.#compensationLatency.getValue() * 1000),
                (deviceId, data, timestamp) => this.#project.sendMIDIFromEngine(deviceId, data, timestamp)))
        this.#commands.setupMIDI(port, sab)
        const fetchSample = <T extends AudioInfo>(uuid: UUID.Bytes, fetch: Func<SampleLoader, Promise<T>>): Promise<T> => {
            const record = (event: SampleLoadEvent): void => variant.recordSampleLoad?.(event)
            record({type: "requested", uuid})
            return fetch(project.sampleManager.getOrCreate(uuid)).then(data => {
                const {numberOfFrames, numberOfChannels, sampleRate} = data
                record({type: "delivered", uuid, numberOfFrames, numberOfChannels, sampleRate})
                return data
            }, (reason: unknown) => {
                record({type: "failed", uuid})
                return Promise.reject(reason)
            })
        }
        Communicator.executor<EngineToClient>(messenger.channel("engine-to-client"), {
                log: (message: string): void => console.info("WORKLET", message),
                error: (reason: unknown) => this.dispatchEvent(new ErrorEvent("error", {error: reason})),
                notice: (notice: EngineNotice): void => RuntimeNotifier.notify({message: this.#describeNotice(notice)}),
                deviceMessage: (uuid: string, message: string): void => {
                    for (const listener of this.#deviceMessageListeners.get(uuid)) {
                        listener(message)
                    }
                },
                ready: (): void => resolve(),
                fetchAudio: (uuid: UUID.Bytes): Promise<AudioData> =>
                    fetchSample(uuid, loader => SampleLoader.frames(loader)),
                fetchSample: (uuid: UUID.Bytes): Promise<PcmData> =>
                    fetchSample(uuid, loader => SampleLoader.stored(loader)),
                fetchSoundfont: (uuid: UUID.Bytes): Promise<SoundfontBank.Bank> => {
                    return new Promise((resolve, reject) => {
                        const handler = project.soundfontManager.getOrCreate(uuid)
                        const subscription = handler.subscribe(state => {
                            if (state.type === "error") {
                                reject(new Error(state.reason))
                                subscription.terminate()
                            } else if (state.type === "loaded") {
                                resolve(handler.soundfont.unwrap("handler.soundfont"))
                                subscription.terminate()
                            }
                        })
                    })
                },
                fetchNamWasm: (): Promise<ArrayBuffer> => NamWasm.fetchBytes(),
                fetchWclapBundle: (url: string): Promise<WclapBundle> => WclapBundles.fetch(url),
                wclapSend: (uuid: string, bytes: ArrayBuffer): void => WclapGuis.deliver(uuid, bytes),
                wclapState: (uuid: string, bytes: ArrayBuffer, url: string, clapId: string, cause: WclapSaveCause): void =>
                    WclapStates.storeFrom(project, uuid, bytes, url, clapId, cause),
                wclapParams: (uuid: string, params: ReadonlyArray<WclapParamInfo>): void =>
                    WclapParameters.reconcile(project, uuid, params),
                wclapParam: (uuid: string, paramId: number, value: number, gesture: WclapParamGesture): void =>
                    WclapParameters.apply(project, uuid, paramId, value, gesture),
                wclapHovered: (uuid: string, paramId: number): void => WclapGuis.hover(uuid, paramId),
                wclapResizeGui: (uuid: string, width: number, height: number): void => WclapGuis.resize(uuid, width, height),
                wclapShowGui: (uuid: string): void => WclapGuis.show(uuid, true),
                wclapHideGui: (uuid: string): void => WclapGuis.show(uuid, false),
                wclapStatus: (uuid: string, status: WclapStatus): void => {
                    WclapFailures.report(project, uuid, this.#wclapStatus.get(uuid), status)
                    this.#wclapStatus.set(uuid, status)
                    for (const listener of this.#wclapStatusListeners.get(uuid)) {listener(status)}
                },
                wclapRequestSave: (uuid: string): void => this.wclapSaveState(UUID.parse(uuid)),
                notifyClipSequenceChanges: (changes: ClipSequencingUpdates): void => {
                    changes.stopped.forEach(uuid => {
                        for (let i = 0; i < this.#playingClips.length; i++) {
                            if (UUID.equals(this.#playingClips[i], uuid)) {
                                this.#playingClips.splice(i, 1)
                                break
                            }
                        }
                    })
                    changes.started.forEach(uuid => this.#playingClips.push(uuid))
                    this.#notifyClipNotification.notify({type: "sequencing", changes})
                },
                switchMarkerState: (state: Nullable<[UUID.Bytes, int]>): void => this.#markerState.setValue(state),
                recordingStarted: (contextTime: number, position: ppqn, generation: int): void => {
                    // a report for an earlier recording, delivered after the next one was prepared
                    if (generation !== this.#recordingGeneration) {return}
                    this.#recordingStart.wrap({contextTime, position})
                },
                transportAnchors: (anchors: ReadonlyArray<TransportAnchor>): void => {
                    // the stop arrives here before the engine state is read on the next animation frame
                    anchors.forEach(({kind, recording, contextTime}) => {
                        if (kind === "stop" && recording) {this.#recordingStop = Option.wrap({contextTime})}
                    })
                    this.#notifyTransportAnchors.notify(anchors)
                }
            } satisfies EngineToClient
        )
        this.#preferences = this.#terminator.own(new PreferencesHost<EngineSettings>(EngineSettingsSchema.parse({})))
        const clockLease = this.#terminator.own(new Terminator())
        this.#terminator.ownAll(
            this.#preferences.catchupAndSubscribe(measure => {
                clockLease.terminate()
                if (measure) {clockLease.own(HRClockWorker.get().lease())}
            }, "debug", "dspLoadMeasurement"),
            AnimationFrame.add(() => reader.tryRead()),
            project.liveStreamReceiver.connect(messenger.channel("engine-live-data")),
            this.#preferences.syncWith(messenger.channel("engine-preferences")),
            variant.connectSync(messenger, project)
        )
    }

    play(): void {
        this.wake()
        this.#commands.play()
    }
    stop(reset: boolean = false): void {this.#commands.stop(reset)}
    setPosition(position: ppqn): void {this.#commands.setPosition(position)}
    prepareRecordingState(countIn: boolean): void {
        this.#recordingGeneration++
        this.#recordingStart.clear()
        this.#commands.prepareRecordingState(countIn, this.#recordingGeneration)
    }
    stopRecording(): void {this.#commands.stopRecording()}
    panic(): void {this.#commands.panic()}
    sleep(): void {
        Atomics.store(this.#controlFlags, 0, 1)
        this.#isPlaying.setValue(false)
        this.#commands.stop(true)
    }
    wake(): void {Atomics.store(this.#controlFlags, 0, 0)}
    loadClickSound(index: 0 | 1, data: AudioData): void {this.#commands.loadClickSound(index, data)}
    wclapOpenGui(uuid: UUID.Bytes): Promise<WclapGuiInfo> {return this.#commands.wclapOpenGui(uuid)}
    wclapCloseGui(uuid: UUID.Bytes): void {this.#commands.wclapCloseGui(uuid)}
    wclapOpenPanel(uuid: UUID.Bytes, height: number): Promise<WclapPanelInfo> {return this.#commands.wclapOpenPanel(uuid, height)}
    wclapResizeGui(uuid: UUID.Bytes, width: number, height: number): Promise<WclapGuiSize> {
        return this.#commands.wclapResizeGui(uuid, width, height)
    }
    wclapReceive(uuid: UUID.Bytes, bytes: ArrayBuffer): void {this.#commands.wclapReceive(uuid, bytes)}
    wclapSaveState(uuid: UUID.Bytes): void {this.#commands.wclapSaveState(uuid)}
    wclapDescribe(url: string): Promise<ReadonlyArray<WclapPluginInfo>> {return this.#commands.wclapDescribe(url)}
    wclapValueToText(uuid: UUID.Bytes, paramId: number, value: number): Promise<string> {
        return this.#commands.wclapValueToText(uuid, paramId, value)
    }
    wclapTextToValue(uuid: UUID.Bytes, paramId: number, text: string): Promise<Nullable<number>> {
        return this.#commands.wclapTextToValue(uuid, paramId, text)
    }
    wclapRetry(url: string): void {this.#commands.wclapRetry(url)}
    scriptMessage(uuid: UUID.Bytes, message: unknown): void {this.#commands.scriptMessage(uuid, message)}
    overrideDeviceField(uuid: UUID.Bytes, key: int, value: boolean | number): void {
        this.#commands.overrideDeviceField(uuid, key, value)
    }
    querySignalGraph(): Promise<SignalGraph> {return this.#commands.querySignalGraph()}
    setFrozenAudio(uuid: UUID.Bytes, audioData: Nullable<AudioData>): void {
        if (isNull(this.#frozenAudioWriter)) {
            this.#commands.setFrozenAudio(uuid, audioData)
        } else {
            this.#frozenAudioWriter(uuid, audioData)
        }
    }

    get isPlaying(): ObservableValue<boolean> {return this.#isPlaying}
    get isRecording(): ObservableValue<boolean> {return this.#isRecording}
    get isCountingIn(): ObservableValue<boolean> {return this.#isCountingIn}
    get countInBeatsRemaining(): ObservableValue<number> {return this.#countInBeatsRemaining}
    get compensationLatency(): ObservableValue<number> {return this.#compensationLatency}
    get compensationExceeded(): ObservableValue<boolean> {return this.#compensationExceeded}
    get position(): ObservableValue<ppqn> {return this.#position}
    get recordingStart(): ObservableOption<RecordingStart> {return this.#recordingStart}
    get recordingStop(): Option<RecordingStop> {return this.#recordingStop}
    get bpm(): ObservableValue<bpm> {return this.#bpm}
    get playbackTimestamp(): MutableObservableValue<number> {return this.#playbackTimestamp}
    get markerState(): ObservableValue<Nullable<[UUID.Bytes, int]>> {return this.#markerState}
    get project(): Project {return this.#project}

    #describeNotice(notice: EngineNotice): string {
        switch (notice.type) {
            case "sidechain-loop":
                return `${this.#labelOf(notice.device)} listens to ${this.#labelOf(notice.source)}, which it feeds. This sidechain is a feedback loop.`
            case "non-finite":
                return `${this.#labelOf(notice.device)} was reset because its output overflowed in a feedback loop.`
            case "plugin-non-finite":
                return `${this.#labelOf(notice.device)} produced invalid output and was reset.`
            case "model-rejected":
                return `${this.#labelOf(notice.device)} could not load this model and passes the signal through.`
            case "device-unavailable":
                return `${PluginCatalogue.byBoxType(notice.boxType).mapOr(({name}) => name, notice.boxType)} could not be loaded and stays silent (${notice.reason}).`
        }
    }

    #labelOf(uuid: string): string {
        const bytes = UUID.parse(uuid)
        const device = this.#project.boxGraph.findBox(bytes).flatMap(box => DeviceBoxUtils.isDeviceBox(box)
            ? Option.wrap(DeviceBoxUtils.lookupLabelField(box).getValue()) : Option.None)
        if (device.nonEmpty()) {return device.unwrap()}
        const find = (outputs: Iterable<LabeledAudioOutput>): Option<string> => {
            for (const output of outputs) {
                if (UUID.equals(output.address.uuid, bytes)) {return Option.wrap(output.label)}
                const nested = output.children().flatMap(children => find(children))
                if (nested.nonEmpty()) {return nested}
            }
            return Option.None
        }
        return find(this.#project.rootBoxAdapter.labeledAudioOutputs()).unwrapOrElse("A device")
    }
    get preferences(): PreferencesHost<EngineSettings> {return this.#preferences}
    get cpuLoad(): ObservableValue<number> {return this.#cpuLoad}
    get perfBuffer(): Float32Array {return this.#perfBuffer}
    get perfIndex(): number {return this.#perfIndex}

    isReady(): Promise<void> {return this.#isReady}
    queryLoadingComplete(): Promise<boolean> {return this.#commands.queryLoadingComplete()}
    noteSignal(signal: NoteSignal): void {this.#commands.noteSignal(signal)}
    /** @deprecated never notifies, read played notes with a NoteStreamReceiver bound to the audio unit's address */
    subscribeNotes(observer: Observer<NoteSignal>): Subscription {return this.#notifyNoteSignals.subscribe(observer)}
    subscribeTransportAnchors(observer: Observer<ReadonlyArray<TransportAnchor>>): Subscription {
        return this.#notifyTransportAnchors.subscribe(observer)
    }
    ignoreNoteRegion(uuid: UUID.Bytes): void {this.#commands.ignoreNoteRegion(uuid)}
    suspendAutomation(uuid: UUID.Bytes): void {this.#commands.suspendAutomation(uuid)}
    scheduleClipPlay(clipIds: ReadonlyArray<UUID.Bytes>): void {
        this.#notifyClipNotification.notify({type: "waiting", clips: clipIds})
        this.#commands.scheduleClipPlay(clipIds)
    }
    scheduleClipStop(trackIds: ReadonlyArray<UUID.Bytes>): void {
        this.#commands.scheduleClipStop(trackIds)
    }
    subscribeClipNotification(observer: Observer<ClipNotification>): Subscription {
        observer({
            type: "sequencing",
            changes: {started: this.#playingClips, stopped: Arrays.empty(), obsolete: Arrays.empty()}
        })
        return this.#notifyClipNotification.subscribe(observer)
    }

    subscribeDeviceMessage(uuid: string, listener: Procedure<string>): Subscription {
        this.#deviceMessageListeners.add(uuid, listener)
        return {terminate: () => this.#deviceMessageListeners.remove(uuid, listener)}
    }

    // The plugin's load status, the last one replayed on subscribe
    subscribeWclapStatus(uuid: string, listener: Procedure<WclapStatus>): Subscription {
        this.#wclapStatusListeners.add(uuid, listener)
        const current = this.#wclapStatus.get(uuid)
        if (isDefined(current)) {listener(current)}
        return {terminate: () => this.#wclapStatusListeners.remove(uuid, listener)}
    }

    registerMonitoringSource(uuid: UUID.Bytes, node: AudioNode, numChannels: 1 | 2, destinationNode: AudioNode): void {
        this.#monitoringRouter!.registerSource(uuid, node, numChannels, destinationNode)
    }

    unregisterMonitoringSource(uuid: UUID.Bytes): void {
        this.#monitoringRouter!.unregisterSource(uuid)
    }

    #updateCpuLoad(budgetMs: number, project: Project): void {
        while (this.#lastPerfReadIndex !== this.#perfIndex) {
            const ms = this.#perfBuffer[this.#lastPerfReadIndex]
            if (ms > this.#maxMsSinceLastUpdate) {this.#maxMsSinceLastUpdate = ms}
            if (ms >= budgetMs) {
                this.#consecutiveOverloadCount++
                if (this.#consecutiveOverloadCount >= 30) {
                    project.handleCpuOverload()
                    this.#consecutiveOverloadCount = 0
                }
            } else {
                this.#consecutiveOverloadCount = 0
            }
            this.#lastPerfReadIndex = (this.#lastPerfReadIndex + 1) % PERF_BUFFER_SIZE
        }
        const now = performance.now()
        if (now - this.#lastCpuLoadUpdate >= 1000) {
            this.#cpuLoad.setValue(Math.round((this.#maxMsSinceLastUpdate / budgetMs) * 100))
            this.#maxMsSinceLastUpdate = 0
            this.#lastCpuLoadUpdate = now
        }
    }

    terminate(): void {
        this.#commands.terminate()
        this.#terminator.terminate()
        this.disconnect()
    }
}