import {
    asInstanceOf,
    DefaultObservableValue,
    EmptyExec,
    Errors,
    Func,
    int,
    isAbsent,
    isDefined,
    isInstanceOf,
    MutableObservableOption,
    Notifier,
    Nullable,
    Observer,
    Option,
    Provider,
    RuntimeNotifier,
    RuntimeSignal,
    safeRead,
    Subscription,
    Terminable,
    Terminator,
    tryCatch,
    UUID
} from "@opendaw/lib-std"
import {ChainedSampleProvider, ChainedSoundfontProvider, ChainedWclapProvider, TrafficMeter} from "@opendaw/studio-p2p"
import {populateStudioMenu} from "@/service/StudioMenu"
import {Snapping} from "@/ui/timeline/Snapping.ts"
import {TrackGrouping} from "@/ui/timeline/tracks/audio-unit/TrackGrouping"
import {TimelineExtent} from "@/ui/timeline/TimelineExtent"
import {PanelContents} from "@/ui/workspace/PanelContents.tsx"
import {createPanelFactory} from "@/ui/workspace/PanelFactory.tsx"
import {Spotlight} from "@/ui/spotlight/Spotlight"
import {NoteEditorTarget} from "@/ui/timeline/editors/notes/NoteEditorTarget"
import {Workspace} from "@/ui/workspace/Workspace.ts"
import {TimelineTool} from "@/ui/timeline/TimelineTool"
import {TimeSelection} from "@/ui/timeline/TimeSelection"
import {BrowseScope} from "@/ui/browse/BrowseScope"
import {ModulatorReveal} from "@/ui/modulation/ModulatorReveal.ts"
import {GrooveReveal} from "@/ui/grooves/GrooveReveal"
import {panelTab} from "@/ui/grooves/PanelTabs"
import {PanelType} from "@/ui/workspace/PanelType.ts"
import {Dialogs} from "@/ui/components/dialogs.tsx"
import {BuildInfo} from "@/BuildInfo.ts"
import {SamplePlayback} from "@/service/SamplePlayback"
import {SampleEditorService} from "@/service/SampleEditorService"
import {ScreenRecorder} from "@/service/ScreenRecorder"
import {ProjectProfileService} from "./ProjectProfileService"
import {StudioNavigation} from "./StudioNavigation"
import {StudioSignal} from "./StudioSignal"
import {AudioOutputDevice} from "@/audio/AudioOutputDevice"
import {FooterLabel} from "@/service/FooterLabel"
import {PPQN} from "@opendaw/lib-dsp"
import {AnimationFrame, Browser, ConsoleCommands, Dragging, Files} from "@opendaw/lib-dom"
import {Promises} from "@opendaw/lib-runtime"
import {ExportConfiguration, InstrumentFactories, SampleLoader} from "@opendaw/studio-adapters"
import {Address} from "@opendaw/lib-box"
import {
    AssetCache,
    AudioContentFactory,
    AudioContexts,
    AudioMaterialAnalyzer,
    AudioWorklets,
    CloudAuthManager,
    EngineFacade,
    EngineWorklet,
    ExternalLib,
    FilePickerAcceptTypes,
    GlobalSampleLoaderManager,
    GlobalSoundfontLoaderManager,
    Project,
    ProjectEnv,
    ProjectMeta,
    ProjectProfile,
    ProjectSignals,
    ProjectStorage,
    Recovery,
    RestartWorklet,
    SampleService,
    SoundfontService,
    StudioPreferences,
    TemplateStorage,
    TimelineRange,
    WasmBpmDetector
} from "@opendaw/studio-core"
import {ProjectDialogs} from "@/project/ProjectDialogs"
import {PresetService} from "@/ui/browse/PresetService"
import {AudioFileBox, AudioUnitBox, NoteClipBox, NoteRegionBox} from "@opendaw/studio-boxes"
import {WasmEngine} from "@opendaw/studio-core-wasm"
import {AudioUnitType} from "@opendaw/studio-enums"
import {Surface} from "@/ui/surface/Surface"
import {SoftwareMIDIPanel} from "@/ui/software-midi/SoftwareMIDIPanel"
import {Mixdowns} from "@/service/Mixdowns"
import {ShadertoyState} from "@/ui/shadertoy/ShadertoyState"
import {CodeEditorState} from "@/ui/code-editor/CodeEditorState"
import {CompositeOverviewState} from "@/ui/composite-overview/CompositeOverviewState"
import {RoomAwareness} from "@/service/RoomAwareness"
import {MidiAccessOnLoad} from "@/service/MidiAccessOnLoad"
import {ArmedCaptures} from "@/service/ArmedCaptures"
import type {ChatService} from "@/chat/ChatService"
import {CallService} from "@/call/CallService"
import {FollowService} from "@/follow/FollowService"
import {AgentConnection} from "@/script/AgentConnection"
import {StudioAssetCache} from "@/storage/StudioAssetCache"

/**
 * I am just piling stuff after stuff in here to boot the environment.
 * I suppose this gets cleaned up sooner or later.
 */

const range = new TimelineRange({padding: 12})
range.minimum = PPQN.fromSignature(3, 8)
range.maxUnits = PPQN.fromSignature(128, 1)
range.showUnitInterval(0, PPQN.fromSignature(9, 1))

const snapping = new Snapping(range)

// The offline analyzer (transient descriptors, tempo, material features) the core worker instantiates once.
const STRETCH_WASM_URL = `${import.meta.env.BASE_URL}wasm-engine/wasm/stretch_wasm.wasm`

// a lower window opens notes on their own screen
const MinStackedHeight = 960

export class StudioService implements ProjectEnv {
    readonly storeArmed = true
    readonly layout = {
        screen: new DefaultObservableValue<Nullable<Workspace.ScreenKeys>>("default"),
        browseScope: new DefaultObservableValue<BrowseScope>(BrowseScope.Samples)
    } as const
    readonly timeline = {
        range,
        snapping,
        clips: {
            count: new DefaultObservableValue(3),
            columns: new DefaultObservableValue(8),
            scroll: new DefaultObservableValue(0),
            visible: StudioPreferences.createMutableObservableValue("timeline", "clips")
        },
        followCursor: StudioPreferences.createMutableObservableValue("timeline", "follow-cursor"),
        tool: new DefaultObservableValue<TimelineTool>("pointer"),
        timeSelection: new MutableObservableOption<TimeSelection>(),
        revealAudioUnit: new Notifier<UUID.Bytes>(),
        primaryVisibility: {
            markers: StudioPreferences.createMutableObservableValue("timeline", "markers"),
            tempo: StudioPreferences.createMutableObservableValue("timeline", "tempo"),
            signature: StudioPreferences.createMutableObservableValue("timeline", "signature"),
            key: StudioPreferences.createMutableObservableValue("timeline", "key"),
            chords: StudioPreferences.createMutableObservableValue("timeline", "chords")
        }
    } as const
    readonly menu = populateStudioMenu(this)
    readonly panelLayout = new PanelContents(createPanelFactory(this))
    readonly spotlight = new Spotlight(this)
    readonly samplePlayback: SamplePlayback
    readonly assetCache: AssetCache
    readonly sampleEditor: SampleEditorService
    readonly recovery = new Recovery(() => this.#projectProfileService.getValue(), this)
    readonly engine = new EngineFacade()
    readonly engineErrors = new Notifier<Event>()
    readonly presets = new PresetService(this)
    readonly agentConnection = new AgentConnection(this)
    readonly materialAnalyzer = new AudioMaterialAnalyzer(STRETCH_WASM_URL)
    readonly screenRecorder: ScreenRecorder

    readonly #softwareKeyboardLifeCycle = new Terminator()
    readonly #signals = new Notifier<StudioSignal>()
    readonly #projectProfileService: ProjectProfileService
    readonly #navigation: StudioNavigation
    readonly #sampleService: SampleService
    readonly #soundfontService: SoundfontService

    readonly #activeCodeEditor: MutableObservableOption<CodeEditorState> = new MutableObservableOption()
    readonly #roomAwareness = new DefaultObservableValue<Nullable<RoomAwareness>>(null)
    readonly #trafficMeter = new DefaultObservableValue<Nullable<TrafficMeter>>(null)
    readonly #chatService = new MutableObservableOption<ChatService>()
    readonly #callService = new MutableObservableOption<CallService>()
    readonly #followService = new MutableObservableOption<FollowService>()

    #shadertoyState: Option<ShadertoyState> = Option.None
    #factoryFooterLabel: Option<Provider<FooterLabel>> = Option.None
    regionModifierInProgress: boolean = false

    constructor(readonly audioContext: AudioContext,
                readonly audioWorklets: AudioWorklets,
                readonly audioDevices: AudioOutputDevice,
                readonly sampleManager: GlobalSampleLoaderManager,
                readonly soundfontManager: GlobalSoundfontLoaderManager,
                readonly chainedSampleProvider: ChainedSampleProvider,
                readonly chainedSoundfontProvider: ChainedSoundfontProvider,
                readonly chainedWclapProvider: ChainedWclapProvider,
                readonly cloudAuthManager: CloudAuthManager,
                readonly buildInfo: BuildInfo) {
        this.#sampleService = new SampleService(audioContext, new WasmBpmDetector(STRETCH_WASM_URL))
        this.screenRecorder = new ScreenRecorder(audioContext, this.engine)
        this.#sampleService.subscribe(([sample, _]) => this.#signals.notify({
            type: "import-sample",
            sample
        }))
        this.#soundfontService = new SoundfontService()
        this.#soundfontService.subscribe(([soundfont, _]) => this.#signals.notify({
            type: "import-soundfont",
            soundfont
        }))
        this.samplePlayback = new SamplePlayback()
        this.assetCache = StudioAssetCache.create(sampleManager, soundfontManager)
        this.sampleEditor = new SampleEditorService(this)
        ModulatorReveal.requested.subscribe(option => option.ifSome(() => {
            if (!this.hasProfile) {return}
            panelTab.setValue("modulators")
            this.switchScreen("modulation")
        }))
        GrooveReveal.requested.subscribe(option => option.ifSome(() => {
            if (!this.hasProfile) {return}
            panelTab.setValue("grooves")
            this.switchScreen("modulation")
        }))
        this.#projectProfileService = new ProjectProfileService({
            env: this,
            sampleService: this.#sampleService, sampleManager: this.sampleManager,
            soundfontService: this.#soundfontService, soundfontManager: this.soundfontManager
        })

        this.#navigation = new StudioNavigation(this.layout.screen, this.#projectProfileService)
        this.#listenProject()
        this.#installConsoleCommands()
        this.#configBeforeUnload()
        this.#checkRecovery()
        this.#listenPreferences()
    }

    get sampleRate(): number {return this.audioContext.sampleRate}
    get sampleService(): SampleService {return this.#sampleService}
    get soundfontService(): SoundfontService {return this.#soundfontService}
    get projectProfileService(): ProjectProfileService {return this.#projectProfileService}

    panicEngine(): void {this.runIfProject(({engine}) => engine.panic())}
    restartEngine(): void {this.runIfProject(({engine}) => engine.restart())}

    async newProject() {
        if (!await this.#projectProfileService.approveLosingChanges()) {return}
        this.#projectProfileService.setValue(Option.wrap(
            new ProjectProfile(UUID.generate(), Project.new(this), ProjectMeta.init("Untitled"), Option.None)))
    }

    async closeProject() {return this.#navigation.closeProject()}

    async browseLocalProjects(): Promise<void> {
        const {status, value} = await Promises.tryCatch(ProjectDialogs.showBrowseDialog(this))
        if (status === "resolved") {
            const [uuid, meta] = value
            await this.#projectProfileService.load(uuid, meta)
        }
    }

    async exportBundle() {return this.#projectProfileService.exportBundle()}
    async importBundle() {return this.#projectProfileService.importBundle()}
    async deleteProject(uuid: UUID.Bytes, meta: ProjectMeta): Promise<void> {
        if (this.#projectProfileService.getValue().ifSome(profile => UUID.equals(profile.uuid, uuid)) === true) {
            await this.closeProject()
        }
        const {status} = await Promises.tryCatch(ProjectStorage.deleteProject(uuid))
        if (status === "resolved") {
            this.#signals.notify({type: "delete-project", meta})
        }
    }

    async deleteTemplate(uuid: UUID.Bytes): Promise<void> {
        const {status} = await Promises.tryCatch(TemplateStorage.deleteTemplate(uuid))
        if (status === "resolved") {
            RuntimeSignal.dispatch(ProjectSignals.StorageUpdated)
        }
    }

    async exportMixdown() {
        return this.#projectProfileService.getValue()
            .ifSome(async (profile) => {
                await this.audioContext.suspend()
                const {status, error} = await Promises.tryCatch(Mixdowns.exportMixdown(profile))
                if (status === "rejected" && !Errors.isAbort(error)) {
                    console.warn(error)
                    RuntimeNotifier.notify({message: "Export failed.", icon: "Warning"})
                }
                AudioContexts.resume(this.audioContext).then()
            })
    }

    async exportStems() {
        return this.#projectProfileService.getValue()
            .ifSome(async (profile) => {
                const {project} = profile
                if (project.rootBox.audioUnits.pointerHub.incoming()
                    .every(({box}) => asInstanceOf(box, AudioUnitBox).type.getValue() === AudioUnitType.Output)) {
                    RuntimeNotifier.notify({message: "No stems to export.", icon: "Info"})
                    return
                }
                const {status: dialogStatus, error: dialogError, value: result} =
                    await Promises.tryCatch(ProjectDialogs.showExportStemsDialog(project))
                if (dialogStatus === "rejected") {
                    if (Errors.isAbort(dialogError)) {return}
                    console.warn(dialogError)
                    RuntimeNotifier.notify({message: "Export failed.", icon: "Warning"})
                    return
                }
                const {configuration, section} = result
                ExportConfiguration.sanitizeExportNamesInPlace(configuration)
                await this.audioContext.suspend()
                const {status, error} = await Promises.tryCatch(Mixdowns.exportStems(profile, configuration, section))
                if (status === "rejected" && !Errors.isAbort(error)) {
                    console.warn(error)
                    RuntimeNotifier.notify({message: "Export failed.", icon: "Warning"})
                }
                AudioContexts.resume(this.audioContext).then()
            })
    }

    async importDawproject() {
        const {DawProjects} = await Promises.guardedRetry(() => import("@/service/DawProjects"), (_reason, count) => count < 10)
        const imported = await DawProjects.importSkeleton(this.sampleService)
        imported.ifSome(skeleton => this.#projectProfileService
                .setProject(Project.fromSkeleton(this, skeleton), "Dawproject"))
    }

    async exportDawproject() {
        const approved = await Dialogs.approve({
            headline: "Export DAWproject",
            message: "DAWproject is an experimental exchange format by Bitwig.\nDevices and their settings may not survive the conversion, so the exported file is not a reliable copy of your project. Do not use it as a backup. To back up your work or send it to another user, use 'Save Bundle File to Disk...' instead.",
            approveText: "Export"
        })
        if (!approved) {return}
        const {DawProjects} = await Promises.guardedRetry(() => import("@/service/DawProjects"), (_reason, count) => count < 10)
        return this.#projectProfileService.getValue().ifSome(profile => DawProjects.exportProfile(profile))
    }

    async importPreset() {await this.presets.loadBundleFromDisk()}

    async importStems(): Promise<void> {
        const fileResult = await Promises.tryCatch(Files.open({types: [FilePickerAcceptTypes.ZipFileType]}))
        if (fileResult.status === "rejected") {return}
        const firstFile = fileResult.value.at(0)
        if (isAbsent(firstFile)) {return}
        const {status, value: JSZip} = await ExternalLib.JSZip()
        if (status === "rejected") {return}
        const zipResult = await Promises.tryCatch(JSZip.loadAsync(await firstFile.arrayBuffer()))
        if (zipResult.status === "rejected") {
            console.warn(zipResult.error)
            RuntimeNotifier.notify({message: "Import failed.", icon: "Warning"})
            return
        }
        const audioEntries = Object.entries(zipResult.value.files)
            .filter(([path, file]) => {
                if (file.dir) {return false}
                const lower = path.toLowerCase()
                if (!lower.endsWith(".wav")) {return false}
                if (lower.startsWith("__macosx/")) {return false}
                const name = path.substring(path.lastIndexOf("/") + 1)
                return !name.startsWith("._")
            })
        if (audioEntries.length === 0) {return}
        if (!this.hasProfile) {
            this.#projectProfileService.setValue(Option.wrap(
                new ProjectProfile(UUID.generate(), Project.new(this), ProjectMeta.init("Untitled"), Option.None)))
        }
        const {editing, boxGraph, api} = this.project
        let aborted = false
        const onCancel = () => {aborted = true}
        let dialog = RuntimeNotifier.progress({headline: "Importing Stems...", cancel: onCancel})
        for (let index = 0; index < audioEntries.length; index++) {
            if (aborted) {break}
            const [path, file] = audioEntries[index]
            const name = path.substring(path.lastIndexOf("/") + 1).replace(/\.wav$/i, "")
            dialog.message = `Importing ${name} (${index + 1}/${audioEntries.length})`
            const arrayBuffer = await file.async("arraybuffer").then(buffer => buffer.slice(0))
            if (aborted) {break}
            const {status, value: sample, error} = await Promises.tryCatch(this.#sampleService.importFile({
                name,
                arrayBuffer
            }))
            if (aborted) {break}
            if (status === "rejected") {
                console.warn(`Failed to import '${name}'`, error)
                dialog.terminate()
                const skip = await RuntimeNotifier.approve({
                    headline: `Failed to import '${name}'`,
                    message: String(error),
                    approveText: "Skip",
                    cancelText: "Cancel Import"
                })
                if (!skip) {break}
                dialog = RuntimeNotifier.progress({headline: "Importing Stems...", cancel: onCancel})
                continue
            }
            const uuid = UUID.parse(sample.uuid)
            await Promises.tryCatch(SampleLoader.loaded(this.sampleManager.getOrCreate(uuid)))
            if (aborted) {break}
            editing.modify(() => {
                const {trackBox, instrumentBox} = api.createInstrument(InstrumentFactories.Tape)
                instrumentBox.label.setValue(name)
                const audioFileBox = boxGraph.findBox<AudioFileBox>(uuid)
                    .unwrapOrElse(() => AudioFileBox.create(boxGraph, uuid, box => {
                        box.fileName.setValue(name)
                        box.startInSeconds.setValue(0)
                        box.endInSeconds.setValue(sample.duration)
                    }))
                AudioContentFactory.createNotStretchedRegion({
                    boxGraph, sample, audioFileBox, position: 0, targetTrack: trackBox
                })
            })
        }
        dialog.terminate()
    }

    runIfProject<R>(procedure: Func<Project, R>): Option<R> {
        return this.#projectProfileService.getValue().map(({project}) => procedure(project))
    }

    get project(): Project {return this.profile.project}
    get optProject(): Option<Project> {return this.projectProfileService.getValue().map(({project}) => project)}
    get profile(): ProjectProfile {return this.#projectProfileService.getValue().unwrap("No profile available")}
    get hasProfile(): boolean {return this.#projectProfileService.getValue().nonEmpty()}

    subscribeSignal<T extends StudioSignal["type"]>(
        observer: Observer<Extract<StudioSignal, { type: T }>>, type: T): Subscription {
        return this.#signals.subscribe(signal => {
            if (signal.type === type) {
                observer(signal as Extract<StudioSignal, { type: T }>)
            }
        })
    }

    switchScreen(key: Nullable<Workspace.ScreenKeys>): void {
        if (key === "notes") {this.runIfProject(NoteEditorTarget.open)}
        this.#navigation.switchScreen(key)
    }

    /** Shows what has been opened for editing. Notes get the whole screen where the stacked panels leave them no height. */
    showContentEditor(): void {
        const notes = this.runIfProject(({userEditingManager: {timeline}}) => timeline.get()
            .mapOr(({box}) => isInstanceOf(box, NoteRegionBox) || isInstanceOf(box, NoteClipBox), false)).unwrapOrElse(false)
        if (notes && window.innerHeight < MinStackedHeight) {
            this.#navigation.switchScreen("notes")
        } else {
            this.panelLayout.showIfAvailable(PanelType.ContentEditor)
        }
    }

    registerFooter(factory: Provider<FooterLabel>): void {
        this.#factoryFooterLabel = Option.wrap(factory)
    }

    factoryFooterLabel(): Option<Provider<FooterLabel>> {return this.#factoryFooterLabel}

    get roomAwareness(): DefaultObservableValue<Nullable<RoomAwareness>> {return this.#roomAwareness}
    setRoomAwareness(value: Nullable<RoomAwareness>): void {this.#roomAwareness.setValue(value)}
    get trafficMeter(): DefaultObservableValue<Nullable<TrafficMeter>> {return this.#trafficMeter}
    setTrafficMeter(value: Nullable<TrafficMeter>): void {this.#trafficMeter.setValue(value)}
    get chatService(): MutableObservableOption<ChatService> {return this.#chatService}
    get callService(): MutableObservableOption<CallService> {return this.#callService}
    get followService(): MutableObservableOption<FollowService> {return this.#followService}

    get optShadertoyState(): Option<ShadertoyState> {return this.#shadertoyState}
    get activeCodeEditor(): MutableObservableOption<CodeEditorState> {return this.#activeCodeEditor}

    get visibleCodeEditor(): Option<CodeEditorState> {
        const state = this.#activeCodeEditor.unwrapOrNull()
        return isDefined(state) && this.layout.screen.getValue() === this.#screenOf(state) ? Option.wrap(state) : Option.None
    }

    openCodeEditor(state: CodeEditorState): void {
        const existing = this.visibleCodeEditor.unwrapOrNull()
        const previousScreen = isDefined(existing) ? existing.previousScreen ?? state.previousScreen : state.previousScreen
        this.layout.screen.setValue(null)
        if (state.type === "script") {
            const returnTo: Option<CompositeOverviewState> = !isDefined(existing) ? state.returnTo
                : existing.type === "composite" ? Option.wrap(existing)
                    : existing.type === "script" ? existing.returnTo : Option.None
            this.#activeCodeEditor.wrap({...state, previousScreen, returnTo})
        } else {
            this.#activeCodeEditor.wrap({...state, previousScreen})
        }
        this.switchScreen(this.#screenOf(state))
    }

    closeCodeEditor(): void {
        const visible = this.visibleCodeEditor.nonEmpty()
        const current = this.#activeCodeEditor.unwrapOrNull()
        const previousScreen = isDefined(current) ? current.previousScreen : null
        const returnTo: Option<CompositeOverviewState> =
            isDefined(current) && current.type === "script" ? current.returnTo : Option.None
        this.#activeCodeEditor.clear()
        if (visible) {
            // Defer the screen switch to avoid cascading UI updates during synchronous
            // box deletion. Switching the screen triggers DevicePanel re-evaluation which
            // clears mounts before remaining pointerHub onRemoved events have finished.
            queueMicrotask(() => {
                if (returnTo.nonEmpty() && returnTo.unwrap().composite.box.isAttached()) {
                    this.openCodeEditor(returnTo.unwrap())
                } else {
                    this.layout.screen.setValue(previousScreen ?? "default")
                }
            })
        }
    }

    #screenOf(state: CodeEditorState): Workspace.ScreenKeys {
        switch (state.type) {
            case "script":
                return "code"
            case "composite":
                return "layers"
            case "midi-mapping":
                return "midi-mapping"
        }
    }

    resetPeaks(): void {this.#signals.notify({type: "reset-peaks"})}

    revealDevice(uuid: UUID.Bytes): void {this.#signals.notify({type: "reveal-device", uuid})}

    async verifyProject() {
        if (!this.hasProfile) {return}
        const {boxGraph} = this.project
        const result = boxGraph.verifyPointers()
        RuntimeNotifier.notify({message: `Project is okay. All ${result.count} pointers are fine.`, icon: "Checkbox"})
    }

    toggleSoftwareKeyboard(): void {
        if (this.isSoftwareKeyboardVisible()) {
            this.#softwareKeyboardLifeCycle.terminate()
        } else {
            const element = SoftwareMIDIPanel({
                lifecycle: this.#softwareKeyboardLifeCycle,
                service: this
            })
            Surface.get(window).floating.appendChild(element)
            this.#softwareKeyboardLifeCycle.own(Terminable.create(() => element.remove()))
        }
    }

    isSoftwareKeyboardVisible(): boolean {return this.#softwareKeyboardLifeCycle.nonEmpty()}

    #listenProject(): void {
        const lifeTime = new Terminator()
        const observer = (optProfile: Option<ProjectProfile>) => {
            this.layout.screen.setValue(null)
            this.#activeCodeEditor.clear()
            this.panelLayout.releasePopouts()
            lifeTime.terminate()
            document.body.classList.toggle("no-project", optProfile.isEmpty())
            if (optProfile.nonEmpty()) {
                const profile = optProfile.unwrap()
                const {project, meta} = profile
                console.debug(`switch to %c${meta.name}%c`, "color: hsl(25, 69%, 63%)", "color: inherit")
                const {timelineBoxAdapter, userEditingManager} = project
                range.showUnitInterval(0, PPQN.fromSignature(9, 1))
                this.#shadertoyState = Option.wrap(lifeTime.own(new ShadertoyState(project)))
                //
                // -------------------------------
                // Show views if content available
                // -------------------------------
                //
                // Tempo
                if (timelineBoxAdapter.tempoTrackEvents.mapOr(collection => !collection.events.isEmpty(), false)) {
                    this.timeline.primaryVisibility.tempo.setValue(true)
                }
                // Signature
                if (timelineBoxAdapter.signatureTrack.size > 0) {
                    this.timeline.primaryVisibility.signature.setValue(true)
                }
                // Key + Chords
                this.timeline.primaryVisibility.key.setValue(!timelineBoxAdapter.keyTrack.events.isEmpty())
                this.timeline.primaryVisibility.chords.setValue(!timelineBoxAdapter.chordTrack.events.isEmpty())
                // Clips
                const maxClipIndex: int = project.rootBoxAdapter.audioUnits.adapters()
                    .reduce((max, unit) => Math.max(max, unit.tracks.values()
                        .reduce((max, track) => Math.max(max, track.clips.collection
                            .getMinFreeIndex()), 0)), 0)
                this.timeline.clips.scroll.setValue(0)
                this.timeline.clips.columns.setValue(Math.max(8, maxClipIndex + 1))
                if (maxClipIndex > 0) {
                    this.timeline.clips.count.setValue(Math.max(maxClipIndex + 1, 3))
                    this.timeline.clips.visible.setValue(true)
                } else {
                    this.timeline.clips.count.setValue(3)
                }
                let screen: Nullable<Workspace.ScreenKeys> = null
                const restart: RestartWorklet = {
                    unload: async (event: unknown) => {
                        if (event instanceof Event) {this.engineErrors.notify(event)}
                        screen = this.layout.screen.getValue()
                        // we need to restart the screen to subscribe to new broadcaster instances
                        this.switchScreen(null)
                        this.engine.releaseWorklet()
                        return Dialogs.info({
                            headline: "Audio-Engine Error",
                            message: String(safeRead(event, "error", "message") ?? "Unknown error"),
                            okText: "Restart Engine",
                            cancelable: false
                        })
                    },
                    load: (engine: EngineWorklet) => {
                        if (!this.#projectProfileService.getValue().contains(profile)) {return}
                        this.engine.setWorklet(engine)
                        this.switchScreen(screen)
                    },
                    failedToStart: (event: unknown) => {
                        // a project without a worklet must not stay open, a screen coming back would mount its devices
                        this.switchScreen("dashboard")
                        this.engine.releaseWorklet()
                        WasmEngine.probe(this.audioContext)
                            .catch(reason => {
                                console.warn("[WorkletProbe] failed", reason)
                                return "unknown"
                            })
                            .then(verdict => {
                                if (event instanceof Event) {this.engineErrors.notify(event)}
                                const dialog = verdict === "options-lost" ? Dialogs.show({
                                    headline: "Please Update Chrome",
                                    content: "This Chrome cannot hand data to the audio engine, a bug in this browser version. Please update Chrome. If this Chromebook is managed by a school or company, ask its administrator to update it.",
                                    cancelable: false
                                }) : Dialogs.show({
                                    headline: "Audio-Engine Error",
                                    content: "This machine cannot run the audio engine. Please file an issue on GitHub or report it on Discord.",
                                    buttons: [{
                                        text: "GitHub",
                                        onClick: () => window.open("https://github.com/andremichelle/openDAW/issues/new?template=bug_report.yml", "github")
                                    }, {
                                        text: "Discord",
                                        onClick: () => window.open("https://discord.opendaw.studio/", "discord")
                                    }],
                                    excludeOk: true,
                                    cancelable: false
                                })
                                dialog.catch(EmptyExec)
                            })
                    }
                }
                this.engine.releaseWorklet()
                const {status, value: worklet, error} = tryCatch(() => project.startAudioWorklet(restart, {}))
                if (status === "failure") {
                    // a project without a worklet must not stay open, a screen coming back would mount its devices
                    this.switchScreen("dashboard")
                    Dialogs.info({
                        headline: "Audio-Engine Error",
                        message: `Could not start the audio engine. Your browser may not support all required features. (${Errors.toString(error)})`,
                        okText: "OK",
                        cancelable: false
                    }).finally()
                    return
                }
                this.engine.setWorklet(worklet)
                lifeTime.ownAll(
                    project,
                    snapping.registerSignatureTrackAdapter(project.timelineBoxAdapter.signatureTrack),
                    TrackGrouping.deselectHiddenTracks(project),
                    userEditingManager.timeline.catchupAndSubscribe(option => option
                        .ifSome(() => AnimationFrame.once(() => this.panelLayout.showIfAvailable(PanelType.ContentEditor)))),
                    TimelineExtent.install(project, range)
                )
                this.#navigation.onProjectOpened()
                ArmedCaptures.restore(project)
                MidiAccessOnLoad.check(project).finally()
            } else {
                this.engine.releaseWorklet()
                range.maxUnits = PPQN.fromSignature(128, 1)
                range.showUnitInterval(0, PPQN.fromSignature(9, 1))
                this.#navigation.onProjectClosed()
            }
        }
        this.#projectProfileService.catchupAndSubscribe(observer)
    }

    #installConsoleCommands(): void {
        ConsoleCommands.exportAccessor("box.graph.boxes",
            () => this.runIfProject(({boxGraph}) => boxGraph.debugBoxes()))
        ConsoleCommands.exportMethod("box.graph.lookup",
            (address: string) => this.runIfProject(({boxGraph}) => boxGraph.findVertex(Address.decode(address)).match({
                none: () => "not found",
                some: vertex => vertex.toString()
            })).match({none: () => "no project", some: value => value}))
        ConsoleCommands.exportAccessor("box.graph.dependencies",
            () => this.runIfProject(project => project.boxGraph.debugDependencies()))
        ConsoleCommands.exportMethod("engine.play",
            () => {
                this.engine.play()
                return this.hasProfile
            })
        ConsoleCommands.exportMethod("engine.stop",
            () => {
                this.engine.stop(true)
                return this.hasProfile
            })
        ConsoleCommands.exportMethod("engine.position", () => this.engine.position.getValue())
        ConsoleCommands.exportMethod("engine.isPlaying", () => this.engine.isPlaying.getValue())
    }

    #configBeforeUnload(): void {
        if (Browser.isLocalHost()) {return}
        window.addEventListener("beforeunload", (event: Event) => {
            if (!navigator.onLine) {event.preventDefault()}
            if ((this.hasProfile && this.profile.hasUnsavedChanges()) || this.sampleEditor.hasUnsavedChanges) {
                event.preventDefault()
            }
        })
    }

    #checkRecovery(): void {
        this.recovery.restoreProfile().then(optProfile => {
            if (optProfile.nonEmpty()) {
                this.#projectProfileService.setValue(optProfile)
            }
        }, EmptyExec)
    }

    #listenPreferences(): void {
        StudioPreferences.catchupAndSubscribe(value =>
            Dragging.usePointerLock = value && Browser.isChrome(), "pointer", "dragging-use-pointer-lock")
        StudioPreferences.catchupAndSubscribe(value =>
            document.body.classList.toggle("experimental-visible", value), "debug", "enable-beta-features")
        StudioPreferences.catchupAndSubscribe(value =>
            document.body.classList.toggle("help-hidden", !value), "visibility", "visible-help-hints")
        StudioPreferences.catchupAndSubscribe(value =>
            AnimationFrame.clampTo60fps = value, "appearance", "clamp-to-60fps")
    }
}