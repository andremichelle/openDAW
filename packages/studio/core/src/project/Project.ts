import {AudioUnitLayoutState} from "./AudioUnitLayoutState"
import {
    asInstanceOf,
    Editing,
    EmptyExec,
    Errors,
    Func,
    isAbsent,
    isDefined,
    isInstanceOf,
    Notifier,
    Observer,
    Option,
    panic,
    Procedure,
    RuntimeNotifier,
    safeExecute,
    SortedSet,
    Subscription,
    Terminable,
    TerminableOwner,
    Terminator,
    UUID
} from "@opendaw/lib-std"
import {AudioUnitType} from "@opendaw/studio-enums"
import {BoxEditing, BoxGraph, DeleteUpdate, NewUpdate, PrimitiveUpdate} from "@opendaw/lib-box"
import type {YSync} from "../ysync/YSync"
import {RoomOverlaps} from "../ysync/RoomOverlaps"
import {RegionColorDefaults} from "../RegionColorDefaults"
import {WarpMarkerGuard} from "./audio/WarpMarkerGuard"
import {
    ApparatDeviceBox,
    AudioBusBox,
    AudioFileBox,
    AudioUnitBox,
    BoxIO,
    BoxVisitor,
    NoteEventBox,
    NoteEventCollectionBox,
    NoteRegionBox,
    RootBox,
    SpielwerkDeviceBox,
    TimelineBox,
    TrackBox,
    UserInterfaceBox,
    WclapParameterBox,
    WerkstattDeviceBox
} from "@opendaw/studio-boxes"
import {
    AnyRegionBoxAdapter,
    AudioUnitBoxAdapter,
    BoxAdapters,
    BoxAdaptersContext,
    ClipSequencing,
    DeviceBoxAdapter,
    DeviceBoxUtils,
    Devices,
    FilteredRemoteSelection,
    FilteredSelection,
    isModulatorBox,
    isModulatorBoxAdapter,
    isVertexOfBox,
    ModulatorBoxAdapter,
    ParameterFieldAdapters,
    PluginBindings,
    ProcessorOptions,
    ProjectMandatoryBoxes,
    ProjectSkeleton,
    RegionAdapters,
    RemoteSelections,
    PluginResolver,
    RootBoxAdapter,
    SampleLoaderManager,
    ScriptCompiler,
    SoundfontLoaderManager,
    TimelineBoxAdapter,
    TrackBoxAdapter,
    TrackType,
    UnionBoxTypes,
    UserEditingManager,
    Validator,
    VaryingTempoMap,
    VertexSelection
} from "@opendaw/studio-adapters"
import {LiveStreamBroadcaster, LiveStreamReceiver} from "@opendaw/lib-fusion"
import {ProjectEnv} from "./ProjectEnv"
import {BoxGraphCopy} from "../BoxGraphCopy"
import {Mixer} from "../Mixer"
import {ProjectApi} from "./ProjectApi"
import {AudioUnitGrouping} from "./AudioUnitGrouping"
import {NestedHostExit} from "./NestedHostExit"
import {ProjectMigration} from "./ProjectMigration"
import {CaptureDevices, CaptureMidi, Recording, RecordingSession, ResolvedNote} from "../capture"
import {EngineFacade} from "../EngineFacade"
import {EngineWorklet} from "../EngineWorklet"
import {MidiDevices, MIDILearning} from "../midi"
import {ProjectValidation} from "./ProjectValidation"
import {ppqn, TempoMap} from "@opendaw/lib-dsp"
import {MidiData} from "@opendaw/lib-midi"
import {StudioPreferences} from "../StudioPreferences"
import {RegionOverlapResolver, TrackFocus} from "../ui"
import {SampleGarbage} from "../samples"
import {AudioUnitFreeze} from "../AudioUnitFreeze"
import {PluginLoader} from "../plugins/PluginLoader"
import {AutomationSuspension} from "./AutomationSuspension"

export type RestartWorklet = {
    unload: Func<unknown, Promise<unknown>>
    load: Procedure<EngineWorklet>
    failedToStart?: Procedure<unknown>
}

export type ProjectCreateOptions = {
    noDefaultUser?: boolean
}

export type MIDIOutMessage = { readonly deviceId: string, readonly data: Uint8Array }

type LoadedScript = { readonly uuid: UUID.Bytes, code: string }

const ScriptDeviceBoxNames: ReadonlyArray<string> =
    [ApparatDeviceBox.ClassName, WerkstattDeviceBox.ClassName, SpielwerkDeviceBox.ClassName]

// Main Entry Point for a Project
export class Project implements BoxAdaptersContext, Terminable, TerminableOwner {
    static new(env: ProjectEnv, options?: ProjectCreateOptions): Project {
        const createDefaultUser = options?.noDefaultUser !== true
        const createOutputMaximizer = StudioPreferences.settings.engine["auto-create-output-maximizer"]
        const {boxGraph, mandatoryBoxes} = ProjectSkeleton.empty({
            createOutputMaximizer,
            createDefaultUser
        })
        const project = new Project(env, boxGraph, mandatoryBoxes)
        if (createDefaultUser) {project.follow(mandatoryBoxes.userInterfaceBoxes[0])}
        return project
    }

    static load(env: ProjectEnv, arrayBuffer: ArrayBuffer): Project {
        return this.fromSkeleton(env, ProjectSkeleton.decode(arrayBuffer))
    }

    // `builds` names the plugin versions of a project from before its boxes did, else the ones recorded on this device
    static async loadAnyVersion(env: ProjectEnv, source: ArrayBuffer, builds: PluginBindings.Bindings = PluginBindings.all()): Promise<Project> {
        console.debug("loadAnyVersion")
        const arrayBuffer = ProjectSkeleton.versioned(source, builds)
        await PluginResolver.resolve(ProjectSkeleton.graphChunk(arrayBuffer))
        await PluginLoader.ensureForGraph(ProjectSkeleton.graphChunk(arrayBuffer))
        const skeleton = ProjectSkeleton.decode(arrayBuffer)
        await ProjectMigration.migrate(env, skeleton)
        return this.fromSkeleton(env, skeleton)
    }

    static fromSkeleton(env: ProjectEnv, skeleton: ProjectSkeleton, followFirstUser: boolean = true): Project {
        ProjectValidation.validate(skeleton)
        const project = new Project(env, skeleton.boxGraph, skeleton.mandatoryBoxes)
        if (followFirstUser) {project.follow(project.userInterfaceBoxes[0])}
        return project
    }

    readonly #midiOutNotifier = new Notifier<MIDIOutMessage>()
    readonly #terminator = new Terminator()
    readonly #sampleRegistrations: SortedSet<UUID.Bytes, { uuid: UUID.Bytes, terminable: Terminable }>
    readonly #userCreatedSamples: SortedSet<UUID.Bytes, UUID.Bytes> = UUID.newSet(uuid => uuid)

    #liveSync: Option<YSync<BoxIO.TypeMap>> = Option.None

    readonly #env: ProjectEnv
    readonly boxGraph: BoxGraph<BoxIO.TypeMap>

    readonly rootBox: RootBox
    readonly userInterfaceBoxes: ReadonlyArray<UserInterfaceBox>
    readonly primaryAudioBusBox: AudioBusBox
    readonly primaryAudioUnitBox: AudioUnitBox
    readonly timelineBox: TimelineBox

    readonly grouping: AudioUnitGrouping
    readonly audioUnitLayout: AudioUnitLayoutState
    readonly api: ProjectApi
    readonly captureDevices: CaptureDevices
    readonly recordingSession: RecordingSession
    readonly editing: Editing
    readonly selection: VertexSelection
    readonly deviceSelection: FilteredSelection<DeviceBoxAdapter>
    readonly modulatorSelection: FilteredSelection<ModulatorBoxAdapter>
    readonly regionSelection: FilteredSelection<AnyRegionBoxAdapter>
    readonly audioUnitSelection: FilteredSelection<AudioUnitBox>
    readonly remoteSelections: RemoteSelections
    readonly remoteDeviceSelection: FilteredRemoteSelection<DeviceBoxAdapter>
    readonly remoteRegionSelection: FilteredRemoteSelection<AnyRegionBoxAdapter>
    readonly boxAdapters: BoxAdapters
    readonly userEditingManager: UserEditingManager
    readonly parameterFieldAdapters: ParameterFieldAdapters
    readonly liveStreamReceiver: LiveStreamReceiver
    readonly midiLearning: MIDILearning
    readonly mixer: Mixer
    readonly tempoMap: TempoMap
    readonly overlapResolver: RegionOverlapResolver
    readonly trackFocus: TrackFocus
    readonly engine = new EngineFacade()
    readonly audioUnitFreeze: AudioUnitFreeze

    readonly #rootBoxAdapter: RootBoxAdapter
    readonly #timelineBoxAdapter: TimelineBoxAdapter
    readonly #loadedScriptCodes = UUID.newSet<LoadedScript>(({uuid}) => uuid)

    #terminated: boolean = false
    #workletStarted: boolean = false

    private constructor(env: ProjectEnv,
                        boxGraph: BoxGraph,
                        {
                            rootBox, userInterfaceBoxes, primaryAudioBusBox, primaryAudioUnitBox, timelineBox
                        }: ProjectMandatoryBoxes) {
        this.#env = env
        this.boxGraph = boxGraph
        this.rootBox = rootBox
        this.userInterfaceBoxes = userInterfaceBoxes
        this.primaryAudioBusBox = primaryAudioBusBox
        this.primaryAudioUnitBox = primaryAudioUnitBox
        this.timelineBox = timelineBox

        this.api = new ProjectApi(this)
        this.grouping = new AudioUnitGrouping(this)
        this.editing = env.createEditing?.(this.boxGraph)
            ?? new BoxEditing(this.boxGraph, box => box instanceof WclapParameterBox)
        this.selection = new VertexSelection(this.editing, this.boxGraph)
        this.parameterFieldAdapters = new ParameterFieldAdapters()
        this.boxAdapters = this.#terminator.own(new BoxAdapters(this))
        this.liveStreamReceiver = this.#terminator.own(new LiveStreamReceiver())
        this.#timelineBoxAdapter = this.boxAdapters.adapterFor(this.timelineBox, TimelineBoxAdapter)
        this.tempoMap = this.#terminator.own(new VaryingTempoMap(this.#timelineBoxAdapter))
        this.deviceSelection = this.#terminator.own(this.selection.createFilteredSelection(
            isVertexOfBox(DeviceBoxUtils.isDeviceBox),
            {
                fx: (adapter: DeviceBoxAdapter) => adapter.box,
                fy: vertex => this.boxAdapters.adapterFor(vertex.box, Devices.isAny)
            }
        ))
        this.modulatorSelection = this.#terminator.own(this.selection.createFilteredSelection(
            isVertexOfBox(isModulatorBox),
            {
                fx: (adapter: ModulatorBoxAdapter) => adapter.box,
                fy: vertex => this.boxAdapters.adapterFor(vertex.box, isModulatorBoxAdapter)
            }
        ))
        this.regionSelection = this.#terminator.own(this.selection.createFilteredSelection(
            isVertexOfBox(UnionBoxTypes.isRegionBox),
            {
                fx: (adapter: AnyRegionBoxAdapter) => adapter.box,
                fy: vertex => RegionAdapters.for(this.boxAdapters, vertex.box)
            }
        ))
        this.audioUnitSelection = this.#terminator.own(this.selection.createFilteredSelection(
            isVertexOfBox(box => isInstanceOf(box, AudioUnitBox) && box.type.getValue() !== AudioUnitType.Output),
            {fx: (unit: AudioUnitBox) => unit, fy: vertex => asInstanceOf(vertex.box, AudioUnitBox)}
        ))
        this.remoteSelections = this.#terminator.own(new RemoteSelections(this.rootBox, this.selection.user))
        this.remoteDeviceSelection = this.#terminator.own(this.remoteSelections.createFilteredSelection(
            isVertexOfBox(DeviceBoxUtils.isDeviceBox),
            {
                fx: (adapter: DeviceBoxAdapter) => adapter.box,
                fy: vertex => this.boxAdapters.adapterFor(vertex.box, Devices.isAny)
            }
        ))
        this.remoteRegionSelection = this.#terminator.own(this.remoteSelections.createFilteredSelection(
            isVertexOfBox(UnionBoxTypes.isRegionBox),
            {
                fx: (adapter: AnyRegionBoxAdapter) => adapter.box,
                fy: vertex => RegionAdapters.for(this.boxAdapters, vertex.box)
            }
        ))
        this.userEditingManager = new UserEditingManager(this.editing)
        this.#terminator.own(new NestedHostExit(this.boxAdapters, this.userEditingManager.audioUnit))
        // a plugin box that enters without its plugin loaded (a Live Room update) starts the load, decision 17
        this.#terminator.own(this.boxGraph.subscribeToAllUpdates({
            onUpdate: update => {
                if (update.type !== "new") {return}
                PluginLoader.keysOf([update.name]).filter(id => !PluginLoader.isLoaded(id)).forEach(id =>
                    PluginLoader.load(id).catch((reason: unknown) => console.warn(`The plugin '${id}' did not load`, reason)))
            }
        }))
        this.midiLearning = this.#terminator.own(new MIDILearning(this))
        this.captureDevices = this.#terminator.own(new CaptureDevices(this))
        this.recordingSession = new RecordingSession(this)
        this.#rootBoxAdapter = this.boxAdapters.adapterFor(this.rootBox, RootBoxAdapter)
        this.audioUnitLayout = this.#terminator.own(new AudioUnitLayoutState(this))
        this.mixer = this.#terminator.own(new Mixer(this.#rootBoxAdapter.audioUnits, this.boxAdapters))
        this.overlapResolver = new RegionOverlapResolver(this.editing, this.api, this.boxAdapters)
        this.trackFocus = this.#terminator.own(new TrackFocus())
        this.audioUnitFreeze = this.#terminator.own(new AudioUnitFreeze(this))
        this.#terminator.own(AutomationSuspension.start(this))

        console.debug(`Project was created on ${this.rootBoxAdapter.created.toString()}`)

        this.#sampleRegistrations = UUID.newSet(({uuid}) => uuid)

        for (const box of this.boxGraph.boxes()) {
            if (box instanceof AudioFileBox) {
                this.#registerSample(box.address.uuid)
            }
        }
        this.#terminator.own(this.boxGraph.subscribeToAllUpdates({
            onUpdate: (update) => {
                if (update instanceof NewUpdate && update.name === AudioFileBox.ClassName) {
                    this.#registerSample(update.uuid)
                    if (this.#userCreatedSamples.hasKey(update.uuid)) {
                        SampleGarbage.unmark(update.uuid).catch(console.warn)
                    }
                } else if (update instanceof DeleteUpdate && update.name === AudioFileBox.ClassName) {
                    this.#unregisterSample(update.uuid)
                    if (this.#userCreatedSamples.hasKey(update.uuid)) {
                        SampleGarbage.mark(update.uuid).catch(console.warn)
                    }
                }
            }
        }))
        const scriptChange = {pending: false}
        this.#terminator.own(this.boxGraph.subscribeToAllUpdates({
            onUpdate: (update) => {
                if (update instanceof NewUpdate) {
                    if (ScriptDeviceBoxNames.includes(update.name)) {scriptChange.pending = true}
                } else if (update instanceof PrimitiveUpdate) {
                    const box = this.boxGraph.findBox(update.address.uuid).unwrapOrNull()
                    if ((box instanceof ApparatDeviceBox || box instanceof WerkstattDeviceBox
                        || box instanceof SpielwerkDeviceBox) && update.address.equals(box.code.address)) {
                        scriptChange.pending = true
                    }
                }
            }
        }))
        this.#terminator.own(WarpMarkerGuard.install(this.boxGraph))
        this.#terminator.own(this.boxGraph.subscribeTransaction({
            onBeginTransaction: () => {},
            onEndTransaction: (rolledBack: boolean) => {
                if (!scriptChange.pending) {return}
                scriptChange.pending = false
                if (!rolledBack && this.#workletStarted) {this.loadScriptDevices()}
            }
        }))
    }

    loadScriptDevices(): void {
        const audioContext = this.#env.audioWorklets.context
        const loadScript = (config: ScriptCompiler.Config, deviceBox: ScriptCompiler.ScriptDeviceBox) => {
            const code = deviceBox.code.getValue()
            const loaded = this.#loadedScriptCodes.opt(deviceBox.address.uuid)
            if (loaded.nonEmpty() && loaded.unwrap().code === code) {return}
            if (loaded.nonEmpty()) {
                loaded.unwrap().code = code
            } else {
                this.#loadedScriptCodes.add({uuid: deviceBox.address.uuid, code})
            }
            ScriptCompiler.create(config).load(audioContext, deviceBox).catch(reason =>
                console.warn(`Failed to load script device ${UUID.toString(deviceBox.address.uuid)}:`, reason))
        }
        for (const box of this.boxGraph.boxes()) {
            if (box instanceof ApparatDeviceBox) {
                loadScript({headerTag: "apparat", registryName: "apparatProcessors", functionName: "apparat"}, box)
            } else if (box instanceof WerkstattDeviceBox) {
                loadScript({headerTag: "werkstatt", registryName: "werkstattProcessors", functionName: "werkstatt"}, box)
            } else if (box instanceof SpielwerkDeviceBox) {
                loadScript({headerTag: "spielwerk", registryName: "spielwerkProcessors", functionName: "spielwerk"}, box)
            }
        }
    }

    startAudioWorklet(restart?: RestartWorklet, options?: ProcessorOptions): EngineWorklet {
        console.debug(`start AudioWorklet`)
        this.#workletStarted = true
        this.loadScriptDevices()
        const lifecycle = this.#terminator.spawn()
        const worklet: EngineWorklet = lifecycle.own(this.#env.audioWorklets.createEngine({project: this, options}))
        let ready = false
        const handler = async (event: unknown) => {
            console.warn(event)
            // we will only accept the first error
            worklet.removeEventListener("error", handler)
            worklet.removeEventListener("processorerror", handler)
            lifecycle.terminate()
            if (!ready && isDefined(restart?.failedToStart)) {return restart.failedToStart(event)}
            await safeExecute(restart?.unload, event)
            if (this.#terminated) {return}
            safeExecute(restart?.load, this.startAudioWorklet(restart))
        }
        worklet.addEventListener("error", handler)
        worklet.addEventListener("processorerror", handler)
        worklet.connect(worklet.context.destination, 0)
        this.engine.setWorklet(worklet)
        worklet.isReady().then(() => {
            ready = true
            this.audioUnitFreeze.replay(worklet)
        })
        return worklet
    }

    handleCpuOverload(): void {
        if (!StudioPreferences.settings.engine["stop-playback-when-overloading"]) {return}
        this.engine.sleep()
        RuntimeNotifier.notify({message: "CPU overload. Playback stopped.", icon: "Info"})
    }

    startRecording(countIn: boolean = true) {
        this.engine.assertWorklet()
        if (this.recordingSession.isRecording) {return}
        Recording.start(this, countIn).catch(reason => {
            if (Errors.isAbort(reason)) {return}
            if (!isInstanceOf(reason, Errors.Warning)) {throw reason}
            console.warn(reason.message)
            RuntimeNotifier.info({headline: "Warning", message: reason.message}).then(EmptyExec)
        })
    }

    stopRecording(): void {
        this.engine.stopRecording()
    }

    isRecording(): boolean {return this.recordingSession.isRecording}

    commitMidiCapture(): void {
        if (this.recordingSession.isRecording) {return}
        const armed = this.captureDevices.filterArmed()
            .filter((capture): capture is CaptureMidi => isInstanceOf(capture, CaptureMidi))
        if (armed.length === 0) {return}
        const focusedTrack = this.trackFocus.track
        const target = focusedTrack
            .flatMap(track => track.optAudioUnit)
            .map(unit => unit.address.uuid)
            .flatMap(uuid => Option.wrap(armed.find(
                capture => UUID.equals(capture.audioUnitBox.address.uuid, uuid))))
            .unwrapOrElse(armed[0])
        const result = target.resolveCapture()
        if (result.isEmpty()) {return}
        const {mode, origin, notes} = result.unwrap()
        const firstPosition = notes[0].position
        const regionPosition: ppqn = mode === "playing"
            ? origin + firstPosition
            : this.engine.position.getValue()
        const regionDuration = notes.reduce(
            (max, note) => Math.max(max, (note.position - firstPosition) + note.duration), 0)
        const targetUuid = target.audioUnitBox.address.uuid
        const focusedMatch = focusedTrack.mapOr(track => track.type === TrackType.Notes, false) && focusedTrack
            .flatMap(track => track.optAudioUnit)
            .mapOr(unit => UUID.equals(unit.address.uuid, targetUuid), false)
        if (focusedMatch) {
            const track = focusedTrack.unwrap()
            this.#commitCapturedNotes(track, regionPosition, regionDuration, firstPosition, notes)
        } else {
            const noteTrackBox = target.audioUnitBox.tracks.pointerHub.incoming()
                .map(({box}) => asInstanceOf(box, TrackBox))
                .find(trackBox => trackBox.type.getValue() === TrackType.Notes)
            if (isAbsent(noteTrackBox)) {return}
            const track = this.boxAdapters.adapterFor(noteTrackBox, TrackBoxAdapter)
            this.#commitCapturedNotes(track, regionPosition, regionDuration, firstPosition, notes)
        }
        target.resetCapture()
    }

    #commitCapturedNotes(track: TrackBoxAdapter, regionPosition: ppqn,
                         regionDuration: ppqn, firstPosition: ppqn,
                         notes: ReadonlyArray<ResolvedNote>): void {
        this.editing.modify(() => {
            const solver = this.overlapResolver.fromRange(track, regionPosition, regionPosition + regionDuration)
            const collection = NoteEventCollectionBox.create(this.boxGraph, UUID.generate())
            const regionBox = NoteRegionBox.create(this.boxGraph, UUID.generate(), box => {
                box.regions.refer(track.box.regions)
                box.events.refer(collection.owners)
                box.position.setValue(regionPosition)
                box.duration.setValue(regionDuration)
                box.loopDuration.setValue(regionDuration)
                box.hue.setValue(RegionColorDefaults.forTrack(track.box))
                box.label.setValue("Captured")
            })
            for (const note of notes) {
                NoteEventBox.create(this.boxGraph, UUID.generate(), box => {
                    box.position.setValue(note.position - firstPosition)
                    box.duration.setValue(note.duration)
                    box.pitch.setValue(note.pitch)
                    box.velocity.setValue(note.velocity)
                    box.events.refer(collection.events)
                })
            }
            solver()
            this.selection.select(regionBox)
        })
    }

    subscribeMidiCaptureAvailable(observer: Observer<boolean>): Subscription {
        const terminator = new Terminator()
        const inner = terminator.own(new Terminator())
        const rebuild = () => {
            inner.terminate()
            const midiCaptures = this.captureDevices.allCaptures()
                .filter((capture): capture is CaptureMidi => isInstanceOf(capture, CaptureMidi))
            const update = () => observer(midiCaptures.some(capture =>
                capture.armed.getValue() && capture.captureNoteOnCount.getValue() > 0))
            for (const capture of midiCaptures) {
                inner.ownAll(
                    capture.armed.subscribe(update),
                    capture.captureNoteOnCount.subscribe(update))
            }
            update()
        }
        terminator.own(this.captureDevices.subscribeChanges(rebuild))
        rebuild()
        return terminator
    }

    get liveSync(): Option<YSync<BoxIO.TypeMap>> {return this.#liveSync}
    attachLiveSync(sync: YSync<BoxIO.TypeMap>): void {
        this.#liveSync = Option.wrap(sync)
        this.own(RoomOverlaps.watch(this.boxGraph, sync))
    }

    follow(box: UserInterfaceBox): void {
        this.userEditingManager.follow(box)
        this.midiLearning.followUser(box.midiControllers)
        this.selection.switch(box.selection)
    }

    own<T extends Terminable>(terminable: T): T {return this.#terminator.own<T>(terminable)}
    ownAll<T extends Terminable>(...terminables: Array<T>): void {return this.#terminator.ownAll<T>(...terminables)}
    spawn(): Terminator {return this.#terminator.spawn()}

    get env(): ProjectEnv {return this.#env}
    get rootBoxAdapter(): RootBoxAdapter {return this.#rootBoxAdapter}
    get timelineBoxAdapter(): TimelineBoxAdapter {return this.#timelineBoxAdapter}
    get sampleManager(): SampleLoaderManager {return this.#env.sampleManager}
    get soundfontManager(): SoundfontLoaderManager {return this.#env.soundfontManager}
    get clipSequencing(): ClipSequencing {return panic("Only available in audio context")}
    get isAudioContext(): boolean {return false}
    get isMainThread(): boolean {return true}
    get primaryAudioUnitBoxAdapter(): AudioUnitBoxAdapter {
        return this.boxAdapters.adapterFor(this.primaryAudioUnitBox, AudioUnitBoxAdapter)
    }
    get liveStreamBroadcaster(): LiveStreamBroadcaster {return panic("Only available in audio context")}

    get skeleton(): ProjectSkeleton {
        return {
            boxGraph: this.boxGraph,
            mandatoryBoxes: {
                rootBox: this.rootBox,
                timelineBox: this.timelineBox,
                primaryAudioBusBox: this.primaryAudioBusBox,
                primaryAudioUnitBox: this.primaryAudioUnitBox,
                userInterfaceBoxes: this.userInterfaceBoxes
            }
        }
    }

    /// What THIS project's engine sent out, before it reaches the (globally shared) device. An internal sink
    /// like the shadertoy port must listen here: a second engine (a video export renders its own copy of the
    /// project) writes to the same device id, and its values would otherwise land in this project's sink.
    subscribeMIDIOut(observer: Observer<MIDIOutMessage>): Subscription {
        return this.#midiOutNotifier.subscribe(observer)
    }

    receivedMIDIFromEngine(midiDeviceId: string, data: Uint8Array, relativeTimeInMs: number): void {
        this.sendMIDIFromEngine(midiDeviceId, data, performance.now() + relativeTimeInMs)
    }

    /// timestamp is in performance.now() time, like MIDIOutput.send
    sendMIDIFromEngine(midiDeviceId: string, data: Uint8Array, timestamp: number): void {
        this.#midiOutNotifier.notify({deviceId: midiDeviceId, data})
        MidiDevices.findOutputDeviceById(midiDeviceId).ifSome(midiOutputDevice => {
            try {
                midiOutputDevice?.send(data, timestamp)
            } catch (reason) {
                console.warn("Failed to send MIDI message", reason)
            }
        })
    }

    collectSampleUUIDs(): ReadonlyArray<UUID.Bytes> {
        return this.boxGraph.boxes()
            .filter(box => box.accept<BoxVisitor<boolean>>({visitAudioFileBox: (_box: AudioFileBox): boolean => true}))
            .map(box => box.address.uuid)
    }

    restartRecording(): void {
        if (this.engine.isRecording.getValue()) {
            const countingIn = this.recordingSession.wasCountingIn
            this.engine.stopRecording()
            this.editing.modify(() => this.captureDevices.filterArmed()
                .forEach(capture => {
                    capture.recordedRegions().forEach(region => region.box.delete())
                    capture.clearRecordedRegions()
                }), false)
            this.engine.stop(true)
            this.engine.setPosition(this.recordingSession.startPosition)
            const subscription = this.engine.isRecording.catchupAndSubscribe(owner => {
                if (!owner.getValue()) {
                    queueMicrotask(() => subscription.terminate())
                    this.startRecording(countingIn)
                }
            })
        } else {
            this.startRecording()
        }
    }

    toArrayBuffer(): ArrayBufferLike {return ProjectSkeleton.encode(this.boxGraph)}

    copy(env?: Partial<ProjectEnv>): Project {
        return Project.load(this.#mergeEnv(env), this.toArrayBuffer() as ArrayBuffer)
    }

    copyWithNewIdentities(env?: Partial<ProjectEnv>): Project {
        const data = BoxGraphCopy.serializeBoxes(this.boxGraph.boxes())
        const boxGraph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        boxGraph.beginTransaction()
        BoxGraphCopy.deserializeBoxes(data, boxGraph, {mapPointer: (_pointer, address) => address})
        boxGraph.endTransaction()
        boxGraph.verifyPointers()
        return Project.fromSkeleton(this.#mergeEnv(env),
            {boxGraph, mandatoryBoxes: ProjectSkeleton.findMandatoryBoxes(boxGraph)})
    }

    invalid(): boolean {
        const now = performance.now()
        const result = Validator.hasOverlappingRegions(this.boxGraph,
            region => this.#liveSync.mapOr(sync => sync.isLocal(region.address.uuid), false))
        if (performance.now() - now > 5) {
            console.warn("Evaluation of invalid project takes more than 5ms")
        }
        return result
    }

    lastRegionAction(): ppqn {
        return this.rootBoxAdapter.audioUnits.adapters()
            .flatMap(audioUnitAdapter => audioUnitAdapter.tracks.values()
                .map(trackAdapter => trackAdapter.regions.collection.asArray().at(-1)))
            .filter(isDefined).reduce((position, region) => Math.max(position, region.complete), 0)
    }

    trackUserCreatedSample(uuid: UUID.Bytes): void {
        this.#userCreatedSamples.add(uuid)
    }

    untrackUserCreatedSample(uuid: UUID.Bytes): void {
        if (this.#userCreatedSamples.hasKey(uuid)) {this.#userCreatedSamples.removeByKey(uuid)}
    }

    terminate(): void {
        this.#terminated = true
        this.#sampleRegistrations.forEach(({terminable}) => terminable.terminate())
        this.#sampleRegistrations.clear()
        this.#terminator.terminate()
    }

    #mergeEnv(env?: Partial<ProjectEnv>): ProjectEnv {
        return {
            audioContext: env?.audioContext ?? this.#env.audioContext,
            audioWorklets: env?.audioWorklets ?? this.#env.audioWorklets,
            sampleManager: env?.sampleManager ?? this.#env.sampleManager,
            soundfontManager: env?.soundfontManager ?? this.#env.soundfontManager,
            sampleService: env?.sampleService ?? this.#env.sampleService,
            soundfontService: env?.soundfontService ?? this.#env.soundfontService,
            createEditing: env?.createEditing ?? this.#env.createEditing,
            storeArmed: env?.storeArmed ?? this.#env.storeArmed
        }
    }

    #registerSample(uuid: UUID.Bytes): void {
        const terminable = this.sampleManager.register(uuid)
        this.#sampleRegistrations.add({uuid, terminable})
    }

    #unregisterSample(uuid: UUID.Bytes): void {
        this.#sampleRegistrations.removeByKey(uuid).terminable.terminate()
    }
}