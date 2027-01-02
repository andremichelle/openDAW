// The WASM engine behind the studio's OFFLINE render contract: a Worker speaking the same
// `OfflineEngineProtocol` (+ engine-commands / engine-to-client port channels) as the TS offline engine
// worker, so `OfflineEngineRenderer` drives either engine unchanged — the seam the step-by-step engine
// replacement leans on (device benchmarks, offline parity renders, later exports). The project snapshot
// is decoded here and streamed into the engine as one full-dump transaction; samples/soundfonts/NAM
// arrive over the EngineToClient RPC exactly like the realtime worklet host.
import {
    Arrays,
    int,
    isDefined,
    Nullable,
    Option,
    Optional,
    Procedure,
    SyncStream,
    Terminable,
    Terminator,
    TimeSpan,
    tryCatch,
    UUID,
    VitalSigns
} from "@opendaw/lib-std"
import {Communicator, Messenger, Port, Wait} from "@opendaw/lib-runtime"
import {AudioAnalyser, AudioData, dbToGain, PcmData, ppqn, RenderQuantum} from "@opendaw/lib-dsp"
import {LiveStreamBroadcaster} from "@opendaw/lib-fusion"
import {SchemaRegistry, UpdateTask} from "@opendaw/lib-box"
import {isPlaceholderSchema, registerBoxSchema} from "./device-linker"
import {BoxIO} from "@opendaw/studio-boxes"
import {
    ClipSequencingUpdates,
    EngineAddresses,
    EngineCommands,
    EngineSettingsSchema,
    EngineStateSchema,
    EngineNotice,
    EngineToClient,
    ExportConfiguration,
    MonitoringMapEntry,
    NoteSignal,
    OfflineEngineInitializeConfig,
    OfflineEngineProtocol,
    OfflineEngineRenderConfig,
    ProjectSkeleton,
    SignalGraph,
    SoundfontBank,
    TransportAnchor,
    WclapBundle,
    WclapGuiInfo,
    WclapPanelInfo,
    WclapGuiSize,
    WclapParamGesture,
    WclapParamInfo,
    WclapSaveCause,
    WclapPluginInfo,
    WclapStatus
} from "@opendaw/studio-adapters"
import {EngineExports, settleCompensation, takeNotices, takeReportMessage} from "./engine-exports"
import {compileDeviceModule, createEngineMemory, fetchDeviceModule, loadEngineModules, pluginModuleAt} from "./engine-modules"
import {isWasmOfflineVariant} from "./protocol"
import {JobBridges} from "./job-bridge"
import {answerJobRequests, JobLifetime, JobWorkers} from "./job-workers"
import {serializeUpdateTasks} from "./sync/serialize-update-tasks"
import {WasmMidiDrain} from "./midi-drain"
import {QuantumStepper} from "./quantum-stepper"
import {SilenceTail} from "./silence-tail"
import {FadeOut} from "./fade-out"
import {
    createWclapBridges,
    describeEngineTrap,
    drainDeviceRequests,
    drainResourceRequests,
    instantiateWasmEngine,
    settleResources
} from "./boot"
// TYPE-ONLY: the module computes its peak decay and RMS window from the `sampleRate` global when it is
// EVALUATED, which only holds after `initialize` has set it. It is pulled in dynamically down there.
import type {PeakBroadcaster} from "../../core-processors/src/PeakBroadcaster"

type EngineState = {
    readonly engine: EngineExports
    readonly memory: WebAssembly.Memory
    readonly log: Procedure<string>
    readonly stateSender: SyncStream.Writer
    readonly sampleRate: int
    readonly pending: Set<Promise<unknown>>
    readonly numberOfChannels: int // 2 for a mixdown; stems * 2 for a stem export
    readonly stems: int // 0 = mixdown (the master output); > 0 = read the stem staging
    readonly midi: WasmMidiDrain // TS offline renders emit MIDI too (the offline worker hosts the full EngineProcessor)
    // Master telemetry over "engine-live-data" (mirrors the realtime processor + the TS EngineProcessor), so a
    // live-stream consumer of an offline render — the video export's shadertoy reads PEAKS/SPECTRUM/WAVEFORM —
    // gets data.
    readonly broadcaster: LiveStreamBroadcaster
    readonly analyser: AudioAnalyser
    readonly peaks: PeakBroadcaster
    readonly broadcasts: ReadonlyArray<Terminable>
    readonly jobs: JobBridges
    totalFrames: int
    running: boolean
    // frames still to drop from the start: the settled delay compensation latency (-1 until settled)
    latencyToTrim: int
    readonly stepper: QuantumStepper
    position: ppqn // the transport the renderer requested, restored after settling
    playing: boolean
}

const settle = (engineState: EngineState): void => {
    if (engineState.latencyToTrim >= 0) {return}
    const {engine, sampleRate, position, playing, numberOfChannels} = engineState
    const scratch: Float32Array[] = Arrays.create(() => new Float32Array(RenderQuantum), numberOfChannels)
    engineState.latencyToTrim = settleCompensation(engine, sampleRate, position, playing,
        () => renderQuantum(engineState, scratch))
}

const trimStart = (engineState: EngineState): int => {
    const start = Math.min(engineState.latencyToTrim, RenderQuantum)
    engineState.latencyToTrim -= start
    return start
}

let state: Option<EngineState> = Option.None

const renderQuantum = (engineState: EngineState, out: Float32Array[]): void => {
    const {engine, memory, log, stems, midi, analyser, peaks, broadcaster, jobs} = engineState
    const rendered = tryCatch(() => engine.render())
    if (rendered.status === "failure") {
        // A wasm trap is an anonymous RuntimeError; the panic handler left the real message in its buffer.
        throw describeEngineTrap(engine, memory, rendered.error, log)
    }
    jobs.releaseDead()
    takeReportMessage(engine, memory).ifSome(message => {throw new Error(`engine: ${message}`)})
    takeNotices(engine, memory).forEach(notice => console.warn("engine notice", notice))
    midi.drain(engine, memory, 0)
    if (stems > 0) {
        // STEM export: each stem's tap lands planar in the stem staging (stem i -> channels 2i / 2i+1).
        const stagingPtr = engine.stem_output_ptr()
        const staging = new Float32Array(memory.buffer, stagingPtr, stems * 2 * RenderQuantum)
        for (let channel = 0; channel < out.length && channel < stems * 2; channel++) {
            out[channel].set(staging.subarray(channel * RenderQuantum, (channel + 1) * RenderQuantum))
        }
        return
    }
    const pointer = engine.output_ptr()
    const buffer = memory.buffer // read AFTER every pointer call: a growing call detaches the old buffer
    out[0].set(new Float32Array(buffer, pointer, RenderQuantum))
    if (out.length > 1) {
        out[1].set(new Float32Array(buffer, pointer + RenderQuantum * Float32Array.BYTES_PER_ELEMENT, RenderQuantum))
    }
    // Feed the master analyser + peak meter and flush the live stream every quantum, exactly like the realtime
    // processor, so an offline live-stream consumer (the video export's shadertoy) receives PEAKS (`iPeaks`,
    // zero without this and shaders scaling by it render black), SPECTRUM and WAVEFORM.
    const analysisPointer = engine.analysis_ptr()
    const analysisLeft = new Float32Array(buffer, analysisPointer, RenderQuantum)
    const analysisRight = new Float32Array(buffer, analysisPointer + RenderQuantum * Float32Array.BYTES_PER_ELEMENT, RenderQuantum)
    analyser.process(analysisLeft, analysisRight, 0, RenderQuantum)
    peaks.process(analysisLeft, analysisRight, 0, RenderQuantum)
    broadcaster.flush()
}

// the worker scope as the messenger's port, the DOM lib types `self` as a Window
const workerScope: Port = {
    postMessage: (message: unknown, transfer?: Array<Transferable>): void => self.postMessage(message, {transfer}),
    get onmessage() {return self.onmessage},
    set onmessage(listener: Nullable<Procedure<MessageEvent>>) {self.onmessage = listener},
    get onmessageerror() {return self.onmessageerror},
    set onmessageerror(listener: Nullable<Procedure<MessageEvent>>) {self.onmessageerror = listener}
}

Communicator.executor<OfflineEngineProtocol>(
    Messenger.for(workerScope, "offline engine worker (worker side)").channel("offline-engine"), {
        async initialize(enginePort: MessagePort, config: OfflineEngineInitializeConfig) {
            // user scripts read the `sampleRate` global of the worklet scope
            Object.assign(globalThis, {sampleRate: config.sampleRate})
            const variant = config.variant
            if (!isWasmOfflineVariant(variant)) {throw new Error("the offline engine got no wasm url")}
            const modules = await loadEngineModules(variant.wasmUrl, variant.extraDevices)
            const memory = createEngineMemory()
            const messenger = Messenger.for(enginePort, "offline engine (worker side)")
            const engineToClient = Communicator.sender<EngineToClient>(
                messenger.channel("engine-to-client"),
                dispatcher => new class implements EngineToClient {
                    log(message: string): void {dispatcher.dispatchAndForget(this.log, message)}
                    error(reason: unknown): void {dispatcher.dispatchAndForget(this.error, reason)}
                    notice(notice: EngineNotice): void {dispatcher.dispatchAndForget(this.notice, notice)}
                    deviceMessage(uuid: string, message: string): void {dispatcher.dispatchAndForget(this.deviceMessage, uuid, message)}
                    fetchAudio(uuid: UUID.Bytes): Promise<AudioData> {return dispatcher.dispatchAndReturn(this.fetchAudio, uuid)}
                    fetchSample(uuid: UUID.Bytes): Promise<PcmData> {return dispatcher.dispatchAndReturn(this.fetchSample, uuid)}
                    fetchSoundfont(uuid: UUID.Bytes): Promise<SoundfontBank.Bank> {return dispatcher.dispatchAndReturn(this.fetchSoundfont, uuid)}
                    fetchNamWasm(): Promise<ArrayBuffer> {return dispatcher.dispatchAndReturn(this.fetchNamWasm)}
                    fetchWclapBundle(url: string): Promise<WclapBundle> {return dispatcher.dispatchAndReturn(this.fetchWclapBundle, url)}
                    wclapSend(uuid: string, bytes: ArrayBuffer): void {dispatcher.dispatchAndForget(this.wclapSend, uuid, bytes)}
                    wclapState(uuid: string, bytes: ArrayBuffer, url: string, clapId: string, cause: WclapSaveCause): void {
                        dispatcher.dispatchAndForget(this.wclapState, uuid, bytes, url, clapId, cause)
                    }
                    wclapParams(uuid: string, params: ReadonlyArray<WclapParamInfo>): void {
                        dispatcher.dispatchAndForget(this.wclapParams, uuid, params)
                    }
                    wclapParam(uuid: string, paramId: number, value: number, gesture: WclapParamGesture): void {
                        dispatcher.dispatchAndForget(this.wclapParam, uuid, paramId, value, gesture)
                    }
                    wclapHovered(uuid: string, paramId: number): void {dispatcher.dispatchAndForget(this.wclapHovered, uuid, paramId)}
                    wclapResizeGui(uuid: string, width: number, height: number): void {
                        dispatcher.dispatchAndForget(this.wclapResizeGui, uuid, width, height)
                    }
                    wclapShowGui(uuid: string): void {dispatcher.dispatchAndForget(this.wclapShowGui, uuid)}
                    wclapHideGui(uuid: string): void {dispatcher.dispatchAndForget(this.wclapHideGui, uuid)}
                    wclapStatus(uuid: string, status: WclapStatus): void {dispatcher.dispatchAndForget(this.wclapStatus, uuid, status)}
                    wclapRequestSave(uuid: string): void {dispatcher.dispatchAndForget(this.wclapRequestSave, uuid)}
                    notifyClipSequenceChanges(changes: ClipSequencingUpdates): void {
                        dispatcher.dispatchAndForget(this.notifyClipSequenceChanges, changes)
                    }
                    switchMarkerState(markerState: Nullable<[UUID.Bytes, int]>): void {
                        dispatcher.dispatchAndForget(this.switchMarkerState, markerState)
                    }
                    recordingStarted(contextTime: number, position: ppqn, generation: int): void {
                        dispatcher.dispatchAndForget(this.recordingStarted, contextTime, position, generation)
                    }
                    transportAnchors(anchors: ReadonlyArray<TransportAnchor>): void {
                        dispatcher.dispatchAndForget(this.transportAnchors, anchors)
                    }
                    ready() {dispatcher.dispatchAndForget(this.ready)}
                })
            const pending: Set<Promise<unknown>> = new Set()
            const track = (promise: Promise<unknown>): void => {
                const guarded = promise.catch(() => {})
                pending.add(guarded)
                guarded.finally(() => pending.delete(guarded))
            }
            // an offline render starts the plugin workers it needs itself, its own instances
            // the render's worker ports, they end with the worker
            const renderLifetime: JobLifetime = {owner: new Terminator(), vitals: new VitalSigns()}
            const jobWorkers = new JobWorkers(variant.jobWorkerUrl ?? null,
                (boxType, index) => variant.pluginWorkers?.[boxType]?.[index] ?? null)
            const jobs: JobBridges = new JobBridges(memory, answerJobRequests(jobWorkers, () => jobs, renderLifetime),
                message => engineToClient.log(message))
            const {engine, link} = instantiateWasmEngine(modules, memory, config.sampleRate, engineToClient,
                createWclapBridges(memory, config.sampleRate, engineToClient, track), () => null, jobs, track)
            // nothing here has a quantum to keep, and a render must not start without its samples
            engine.set_sample_float_budget(0xFFFFFFFF)
            engine.set_chase_notes(config.playback.chaseNotes ? 1 : 0)
            engine.set_chase_notes_on_loop_wrap(config.playback.chaseNotesOnLoopWrap ? 1 : 0)
            engine.set_truncate_notes_at_region_end(config.playback.truncateNotesAtRegionEnd ? 1 : 0)
            // The metronome is OFF unless the export configuration asks for it: a mixdown must never pick up a
            // click by accident. The LIVE engine takes these off the "engine-preferences" channel, which an
            // offline render has no host for, so they are settled once here (TS ExportMetronomeConfiguration).
            const metronomeConfig = config.exportConfiguration?.metronome
            const metronomeAudible = ExportConfiguration
                .isMetronomeAudible(Option.wrap(config.exportConfiguration))
            engine.set_metronome_enabled(metronomeAudible ? 1 : 0)
            if (metronomeAudible) {
                const {gain, beatSubDivision, monophonic} = {
                    ...EngineSettingsSchema.parse({}).metronome, ...metronomeConfig?.settings
                }
                engine.set_metronome_gain(gain)
                engine.set_metronome_beat_sub_division(beatSubDivision)
                engine.set_metronome_monophonic(monophonic ? 1 : 0)
                // Custom click PCM, mirroring the realtime processor's loadClickSound: allocate, copy the
                // planes into wasm memory, attach. Absent slots keep the engine's synthesized 880/440Hz
                // defaults. These arrive in the config rather than as a command because the render loop never
                // yields, so a racing command would only land after the render had finished.
                const setClickSound = (index: 0 | 1, data: Optional<AudioData>): void => {
                    if (!isDefined(data)) {return}
                    const {frames, numberOfFrames, numberOfChannels, sampleRate} = data
                    const channels = Math.min(numberOfChannels, 2)
                    const pcm = engine.click_allocate(numberOfFrames, channels)
                    for (let channel = 0; channel < channels; channel++) {
                        new Float32Array(memory.buffer, pcm + channel * numberOfFrames * 4, numberOfFrames)
                            .set(frames[channel])
                    }
                    engine.set_click_sound(index, numberOfFrames, channels, sampleRate)
                }
                setClickSound(0, metronomeConfig?.clickSounds?.downbeat)
                setClickSound(1, metronomeConfig?.clickSounds?.beat)
            }
            // The project's plugin schemas first: this realm decodes the boxes and its engine reads them.
            config.schemas?.forEach(schema => SchemaRegistry.register(schema))
            config.placeholders?.forEach(placeholder => SchemaRegistry.registerPlaceholder(placeholder))
            SchemaRegistry.engineSchemas().forEach(schema => registerBoxSchema(engine, memory, schema, isPlaceholderSchema(schema)))
            // The project snapshot as ONE full-dump transaction (the SyncSource initialize analog).
            const {boxGraph} = ProjectSkeleton.decode(config.project)
            const tasks: Array<UpdateTask<BoxIO.TypeMap>> = boxGraph.boxes().map(box =>
                ({type: "new", name: box.name as keyof BoxIO.TypeMap, uuid: box.address.uuid, buffer: box.toArrayBuffer()}))
            const bytes = new Uint8Array(serializeUpdateTasks(tasks))
            const pointer = engine.input_reserve(bytes.length)
            new Uint8Array(memory.buffer, pointer, bytes.length).set(bytes)
            if (engine.apply_updates(bytes.length) !== 0) {
                throw new Error("apply_updates rejected the project snapshot")
            }
            // STEM export: hand the per-unit options to the engine BEFORE bind, in export order
            // ([uuid 16][flags u32 LE]: 1 includeAudioEffects, 2 includeSends, 4 useInstrumentOutput,
            // 8 skipChannelStrip) — the chain wiring consults them (TS builds units with AudioUnitOptions).
            const stems = config.exportConfiguration?.stems
            const stemKeys = isDefined(stems) ? Object.keys(stems) : []
            // The metronome stem is appended AFTER the unit stems and only exists in a stems render (in a
            // mixdown the click mixes into the stereo pair instead of adding one).
            const metronomeStem = isDefined(stems) && isDefined(metronomeConfig?.stem)
            const stemPairs = stemKeys.length + (metronomeStem ? 1 : 0)
            if (stemPairs > 0) {
                // Guarded: a metronome-ONLY export (every unit deselected) has no records to write, and
                // reserving zero bytes to hand the engine an empty slice is meaningless.
                if (stemKeys.length > 0) {
                    const recordsPtr = engine.input_reserve(stemKeys.length * 20)
                    const view = new DataView(memory.buffer, recordsPtr, stemKeys.length * 20)
                    stemKeys.forEach((key, index) => {
                        const stem = stems![key]
                        new Uint8Array(memory.buffer, recordsPtr + index * 20, 16).set(UUID.parse(key))
                        view.setUint32(index * 20 + 16,
                            (stem.includeAudioEffects ? 1 : 0) | (stem.includeSends ? 2 : 0)
                            | (stem.useInstrumentOutput ? 4 : 0) | ((stem.skipChannelStrip ?? false) ? 8 : 0), true)
                    })
                }
                engine.set_stem_export(stemKeys.length, metronomeStem ? 1 : 0)
            }
            if (engine.bind() !== 0) {
                throw new Error("the project snapshot carries no TimelineBox")
            }
            const midi = new WasmMidiDrain()
            // Master telemetry over the SAME "engine-live-data" channel the realtime processor + TS
            // EngineProcessor use, so a live-stream consumer of an offline render (the video export's
            // shadertoy subscribes to PEAKS/SPECTRUM/WAVEFORM) receives data.
            const broadcaster = LiveStreamBroadcaster.create(messenger, "engine-live-data")
            const analyser = new AudioAnalyser()
            // Imported HERE, not at the top: the class derives its peak decay and RMS window from the
            // `sampleRate` global at module evaluation, which was only assigned above.
            const {PeakBroadcaster} = await import("../../core-processors/src/PeakBroadcaster")
            const peaks = new PeakBroadcaster(broadcaster, EngineAddresses.PEAKS)
            const spectrum = new Float32Array(analyser.numBins())
            const waveform = new Float32Array(analyser.numBins())
            const broadcasts: ReadonlyArray<Terminable> = [
                peaks,
                broadcaster.broadcastFloats(EngineAddresses.SPECTRUM, spectrum, (hasSubscribers) => {
                    if (!hasSubscribers) {return}
                    spectrum.set(analyser.bins())
                    analyser.decay = true
                }),
                broadcaster.broadcastFloats(EngineAddresses.WAVEFORM, waveform, (hasSubscribers) => {
                    if (!hasSubscribers) {return}
                    waveform.set(analyser.waveform())
                })
            ]
            const log: Procedure<string> = message => engineToClient.log(message)
            const onError = (reason: unknown): void => engineToClient.error(describeEngineTrap(engine, memory, reason, log))
            const drainRequests = (): void => {
                drainResourceRequests(engine, memory, engineToClient, pending, config.sampleRate, onError,
                    config.fetchSample === true)
                drainDeviceRequests(engine, memory,
                    boxType => compileDeviceModule(fetchDeviceModule(variant.wasmUrl, boxType, variant.extraDevices,
                        pluginModuleAt(plugin => variant.pluginModules?.[plugin] ?? null))),
                    link, pending, onError, drainRequests, log,
                    (boxType, reason) => engineToClient.error(new Error(`device '${boxType}' stays silent: ${reason}`)))
            }
            drainRequests()
            const stateSender = SyncStream.writer(EngineStateSchema(), config.syncStreamBuffer, engineState => {
                const statePtr = engine.engine_state_ptr()
                const view = new DataView(memory.buffer, statePtr, engine.engine_state_len())
                engineState.position = view.getFloat32(0)
                engineState.bpm = view.getFloat32(4)
                engineState.playbackTimestamp = 0
                engineState.countInBeatsRemaining = 0
                engineState.isPlaying = view.getUint8(16) === 1
                engineState.isCountingIn = false
                engineState.isRecording = false
                engineState.compensationLatency = engine.compensation_latency() / config.sampleRate
                engineState.compensationExceeded = engine.compensation_exceeded() !== 0
                engineState.recordingStopTime = Number.NaN
            })
            Communicator.executor<EngineCommands>(messenger.channel("engine-commands"), {
                play: (): void => {
                    state.ifSome(engineState => engineState.playing = true)
                    engine.play()
                },
                stop: (reset: boolean): void => {
                    state.ifSome(engineState => {
                        engineState.playing = false
                        if (reset) {engineState.stepper.clear()}
                    })
                    engine.pause()
                    if (reset) {engine.stop()}
                },
                setPosition: (position: ppqn): void => {
                    state.ifSome(engineState => {
                        engineState.position = position
                        engineState.stepper.clear()
                    })
                    engine.set_position(position)
                },
                prepareRecordingState: (_countIn: boolean, _generation: int): void => {},
                stopRecording: (): void => {},
                queryLoadingComplete: (): Promise<boolean> => settleResources(pending).then(() => true),
                panic: (): void => {},
                loadClickSound: (_index: 0 | 1, _data: AudioData): void => {},
                setFrozenAudio: (_uuid: UUID.Bytes, _audioData: Nullable<AudioData>): void => {},
                updateMonitoringMap: (_map: ReadonlyArray<MonitoringMapEntry>): void => {},
                noteSignal: (_signal: NoteSignal): void => {},
                ignoreNoteRegion: (_uuid: UUID.Bytes): void => {},
                suspendAutomation: (_uuid: UUID.Bytes): void => {},
                scheduleClipPlay: (_clipIds: ReadonlyArray<UUID.Bytes>): void => {},
                scheduleClipStop: (_trackIds: ReadonlyArray<UUID.Bytes>): void => {},
                setupMIDI: (port: MessagePort, buffer: SharedArrayBuffer): void => midi.connect(port, buffer),
                wclapOpenGui: (_uuid: UUID.Bytes): Promise<WclapGuiInfo> => Promise.resolve({uri: "", width: 0, height: 0, resizable: false, aspectRatio: 0}),
                wclapCloseGui: (_uuid: UUID.Bytes): void => {},
                wclapOpenPanel: (_uuid: UUID.Bytes, _height: number): Promise<WclapPanelInfo> => Promise.resolve({uri: "", width: 0}),
                wclapResizeGui: (_uuid: UUID.Bytes, width: number, height: number): Promise<WclapGuiSize> =>
                    Promise.resolve({width, height}),
                wclapReceive: (_uuid: UUID.Bytes, _bytes: ArrayBuffer): void => {},
                wclapSaveState: (_uuid: UUID.Bytes): void => {},
                wclapDescribe: (_url: string): Promise<ReadonlyArray<WclapPluginInfo>> => Promise.resolve([]),
                wclapValueToText: (_uuid: UUID.Bytes, _paramId: number, _value: number): Promise<string> => Promise.resolve(""),
                wclapTextToValue: (_uuid: UUID.Bytes, _paramId: number, _text: string): Promise<Nullable<number>> =>
                    Promise.resolve(null),
                wclapRetry: (_url: string): void => {},
                scriptMessage: (_uuid: UUID.Bytes, _message: unknown): void => {},
                overrideDeviceField: (_uuid: UUID.Bytes, _key: int, _value: boolean | number): void => {},
                querySignalGraph: (): Promise<SignalGraph> =>
                    Promise.resolve({sampleRate: 0, maxCompensation: 0, nodes: [], edges: []}),
                terminate: (): void => {}
            })
            enginePort.start()
            // `stemPairs` already counts the metronome stem, so the channel count and the staging read
            // below stay in step with what `set_stem_export` allocated.
            const numberOfChannels = stemPairs > 0 ? stemPairs * 2 : 2
            state = Option.wrap({
                engine, memory, log, stateSender, pending, midi, broadcaster, analyser, peaks, broadcasts, jobs,
                sampleRate: config.sampleRate,
                numberOfChannels,
                stems: stemPairs,
                totalFrames: 0,
                running: false,
                latencyToTrim: -1,
                stepper: new QuantumStepper(numberOfChannels),
                position: 0,
                playing: false
            })
            engineToClient.ready()
        },
        // The studio registers scriptable-device user code this way; the wasm ScriptBridges reads the
        // same `globalThis.openDAW` registries the injected code populates.
        async addModule(code: string): Promise<void> {
            new Function(code)()
        },
        async step(numSamples: int): Promise<Float32Array[]> {
            const engineState = state.unwrap("state.step")
            const {stateSender, pending} = engineState
            await settleResources(pending) // resources may resolve lazily after loading was queried
            // The loop stays fully SYNCHRONOUS (like the TS offline worker's step): every resource resolved
            // above, and a per-second `setTimeout(0)` yield would cost more than the render itself (~4ms
            // clamped, ×60 — measured as 260ms of a 297ms empty render).
            settle(engineState)
            await settleResources(pending) // the settle quanta may deliver a model and start a lazy module load
            // the settle quanta let devices hand work to their plugin workers, the render starts when it is done
            await engineState.jobs.settled()
            return engineState.stepper.stepWaiting(numSamples,
                () => engineState.jobs.running > 0 ? engineState.jobs.settled() : null, outputChannels => {
                renderQuantum(engineState, outputChannels)
                stateSender.tryWrite()
                return trimStart(engineState)
            })
        },
        async render(config: OfflineEngineRenderConfig) {
            const engine = state.unwrap("state.render")
            const {silenceThresholdDb, silenceDurationSeconds, minDurationSeconds, maxDurationSeconds} = config
            const tail = new SilenceTail(dbToGain(silenceThresholdDb ?? -72.0),
                Math.ceil((silenceDurationSeconds ?? 10) * engine.sampleRate),
                Math.ceil((minDurationSeconds ?? 0) * engine.sampleRate), engine.sampleRate / 4)
            const maxFrames = isDefined(maxDurationSeconds) ? Math.ceil(maxDurationSeconds * engine.sampleRate) : Infinity
            const {numberOfChannels} = state.unwrap("state.render")
            const chunks: Float32Array[][] = Arrays.create(() => [], numberOfChannels)
            let lastYield = 0
            engine.running = true
            await Wait.timeSpan(TimeSpan.seconds(0))
            settle(engine)
            await settleResources(engine.pending) // the settle quanta may deliver a model and start a lazy module load
            await engine.jobs.settled()
            let endedInSilence = false
            while (engine.running && engine.totalFrames < maxFrames) {
                // a job a device submitted in the last block is taken over in this one, as in every render
                if (engine.jobs.running > 0) {await engine.jobs.settled()}
                const outputChannels: Float32Array[] = Arrays.create(() => new Float32Array(RenderQuantum), numberOfChannels)
                renderQuantum(engine, outputChannels)
                const start = trimStart(engine)
                if (start === RenderQuantum) {continue}
                const kept = start === 0 ? outputChannels : outputChannels.map(channel => channel.subarray(start))
                if (!tail.accept(kept)) {
                    endedInSilence = true
                    break
                }
                for (let channel = 0; channel < numberOfChannels; channel++) {
                    chunks[channel].push(kept[channel].slice())
                }
                engine.totalFrames += kept[0].length
                engine.stateSender.tryWrite()
                if (engine.totalFrames - lastYield >= engine.sampleRate) {
                    lastYield = engine.totalFrames
                    await new Promise(resolve => setTimeout(resolve, 0))
                }
            }
            const framesToKeep = tail.framesToKeep
            const reachedLimit = engine.running && !endedInSilence && engine.totalFrames >= maxFrames
            const output = Arrays.create(channelIndex => {
                const total = new Float32Array(framesToKeep)
                let offset = 0
                for (const chunk of chunks[channelIndex]) {
                    if (offset >= framesToKeep) {break}
                    const toCopy = Math.min(chunk.length, framesToKeep - offset)
                    total.set(chunk.subarray(0, toCopy), offset)
                    offset += toCopy
                }
                return total
            }, numberOfChannels)
            if (reachedLimit) {FadeOut.apply(output, engine.sampleRate)}
            return output
        },
        stop() { state.unwrap("state.stop").running = false }
    }
)

export {}
