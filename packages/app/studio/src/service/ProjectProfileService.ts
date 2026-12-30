import {CommunityLink} from "@/community/CommunityLink"
import {CommunityTemplateAPI} from "@/community/CommunityTemplateAPI"
import {CommunityTemplateIndex} from "@/community/CommunityTemplateIndex"
import {CommunityConnection} from "@/community/CommunityConnection"
import {CommunityTemplateShare} from "@/community/CommunityTemplateShare"
import {
    DefaultObservableValue,
    Errors,
    MutableObservableOption,
    Notifier,
    Nullable,
    Observer,
    Option,
    RuntimeNotifier,
    RuntimeSignal,
    Terminable,
    UUID
} from "@opendaw/lib-std"
import {ProjectDialogs} from "@/project/ProjectDialogs"
import {Dialogs} from "@/ui/components/dialogs"
import {Promises} from "@opendaw/lib-runtime"
import {Files} from "@opendaw/lib-dom"
import {
    FilePickerAcceptTypes,
    PluginLoader,
    Project,
    ProjectBundle,
    ProjectCopies,
    ProjectEnv,
    ProjectMeta,
    ProjectMigration,
    ProjectProfile,
    ProjectSignals,
    ProjectStorage,
    SampleService,
    SoundfontService,
    TemplateStorage
} from "@opendaw/studio-core"
import {PluginBindings, PluginResolver, ProjectSkeleton, SampleLoaderManager, SoundfontLoaderManager} from "@opendaw/studio-adapters"
import {BoxGraph} from "@opendaw/lib-box"
import {BoxIO} from "@opendaw/studio-boxes"
import {WclapMissing} from "@/service/WclapMissing"
import {SameSoundUpdates} from "@/service/SameSoundUpdates"

// a project that cannot open says why, the console keeps the stack
const reportOpenFailure = async (headline: string, error: unknown): Promise<void> => {
    console.warn(error)
    await RuntimeNotifier.info({headline, message: error instanceof Error ? error.message : String(error)})
}

export class ProjectProfileService {
    readonly #profile: MutableObservableOption<ProjectProfile>
    readonly #opened: Notifier<ProjectProfile>

    readonly #env: ProjectEnv
    readonly #sampleService: SampleService
    readonly #sampleManager: SampleLoaderManager
    readonly #soundfontService: SoundfontService
    readonly #soundfontManager: SoundfontLoaderManager

    constructor({env, sampleService, sampleManager, soundfontService, soundfontManager}: {
        env: ProjectEnv,
        sampleService: SampleService,
        sampleManager: SampleLoaderManager,
        soundfontService: SoundfontService,
        soundfontManager: SoundfontLoaderManager
    }) {
        this.#env = env
        this.#sampleService = sampleService
        this.#sampleManager = sampleManager
        this.#soundfontService = soundfontService
        this.#soundfontManager = soundfontManager
        this.#profile = new MutableObservableOption<ProjectProfile>()
        this.#opened = new Notifier<ProjectProfile>()
    }

    getValue(): Option<ProjectProfile> {return this.#profile}
    setValue(value: Option<ProjectProfile>): void {this.#profile.wrapOption(value)}
    subscribe(observer: Observer<Option<ProjectProfile>>): Terminable {
        return this.#profile.subscribe(observer)
    }
    catchupAndSubscribe(observer: Observer<Option<ProjectProfile>>): Terminable {
        observer(this.#profile)
        return this.#profile.subscribe(observer)
    }

    // a stored or received project, not a copy to go back to, a live room or a new one
    open(profile: ProjectProfile): void {
        this.#profile.wrap(profile)
        this.#opened.notify(profile)
    }
    subscribeOpened(observer: Observer<ProjectProfile>): Terminable {return this.#opened.subscribe(observer)}

    async save(): Promise<void> {
        return this.#profile.ifSome(async profile => {
            if (!profile.saved()) {return this.saveAs()}
            // OPFS can go unavailable AFTER a successful boot probe (Safari/Firefox flakiness, storage eviction),
            // so the write can reject even though startup passed. Fail soft and retryable: the profile and its
            // unsaved changes stay intact, the user can save again.
            const {status, error} = await Promises.tryCatch(profile.save())
            if (status === "rejected") {
                console.warn(error)
                RuntimeNotifier.notify({
                    message: "Could not save project (storage temporarily unavailable). Please try again.",
                    icon: "Warning"
                })
            }
        })
    }

    async approveLosingChanges(): Promise<boolean> {
        const hasChanges = this.#profile.mapOr(profile => profile.hasUnsavedChanges(), false)
        if (!hasChanges) {return true}
        return RuntimeNotifier.approve({
            headline: "Closing Project?",
            message: "You will lose all progress!"
        })
    }

    async saveAs(): Promise<void> {
        return this.#profile.ifSome(async profile => {
            const {status, value: meta} = await Promises.tryCatch(ProjectDialogs.showSaveDialog({
                headline: "Save Project",
                meta: profile.meta
            }))
            if (status === "rejected") {return}
            const {status: saveStatus, value: optProfile, error} = await Promises.tryCatch(profile.saveAs(meta))
            if (saveStatus === "rejected") {
                console.warn(error)
                RuntimeNotifier.notify({
                    message: "Could not save project (storage temporarily unavailable). Please try again.",
                    icon: "Warning"
                })
                return
            }
            optProfile.ifSome(profile => this.#profile.wrap(profile))
        })
    }

    async saveAsTemplate(): Promise<void> {
        return this.#profile.ifSome(async profile => {
            const connection = CommunityConnection.current.unwrapOrNull()
            const {status, value: choice} = await Promises.tryCatch(
                ProjectDialogs.showTemplateNameDialog(profile.meta.name, connection !== null))
            if (status === "rejected") {return}
            // Save to Community sends it to the community alone, nothing kept here (founder, 2026-12-11)
            if (choice.share && connection !== null) {
                await CommunityTemplateShare.share(profile, choice.name, connection)
                return
            }
            const {status: saveStatus, error} =
                await Promises.tryCatch(TemplateStorage.saveAsTemplate(profile, choice.name))
            if (saveStatus === "rejected") {
                console.warn(error)
                RuntimeNotifier.notify({message: "Could not save template.", icon: "Warning"})
                return
            }
            RuntimeSignal.dispatch(ProjectSignals.StorageUpdated)
        })
    }

    // offers to browse for each file of the project that is not on this device
    async replaceMissingFiles({boxGraph}: Project): Promise<void> {
        await this.#sampleService.replaceMissingFiles(boxGraph, this.#sampleManager)
        await this.#soundfontService.replaceMissingFiles(boxGraph, this.#soundfontManager)
        await WclapMissing.resolve(boxGraph)
    }

    async openTemplate(uuid: UUID.Bytes, meta: ProjectMeta) {
        if (!await this.approveLosingChanges()) {return}
        const {status, value: project, error} = await Promises.tryCatch(
            TemplateStorage.loadTemplate(uuid)
                .then(buffer => Project.loadAnyVersion(this.#env, buffer))
                .then(template => template.copyWithNewIdentities()))
        if (status === "rejected") {
            await reportOpenFailure("Could not open template", error)
            return
        }
        await this.replaceMissingFiles(project)
        await SameSoundUpdates.apply(project)
        const cover = await TemplateStorage.loadCover(uuid)
        this.open(new ProjectProfile(UUID.generate(), project, ProjectMeta.copy(meta), cover))
    }

    // A template from the openDAW Community (its plans/23-project-templates.md): a bundle with its own sounds (founder,
    // 2026-12-11), which go into this studio's libraries; opened as a local template is, new identities for its boxes
    // and a new project id, saved as a new project
    async openCommunityTemplate(entry: CommunityTemplateIndex.Entry, connection: Nullable<CommunityLink.Connection>) {
        if (!await this.approveLosingChanges()) {return}
        const api = CommunityTemplateAPI.get()
        const {status, value: project, error} = await Promises.tryCatch(
            api.load(entry, connection)
                .then(buffer => ProjectBundle.decode(this.#env, buffer))
                .then(template => template.project.copyWithNewIdentities()))
        if (status === "rejected") {
            await reportOpenFailure("Could not open template", error)
            return
        }
        await this.replaceMissingFiles(project)
        await SameSoundUpdates.apply(project)
        const meta = ProjectMeta.init(entry.name)
        meta.description = entry.description
        meta.tags = [...entry.tags]
        // a template has no cover (the community's plans/23)
        this.open(new ProjectProfile(UUID.generate(), project, meta, Option.None))
    }

    async load(uuid: UUID.Bytes, meta: ProjectMeta) {
        if (!await this.approveLosingChanges()) {return}
        const start = performance.now()
        const trace = (stage: string) =>
            console.debug(`[ProjectLoad] ${stage} (${(performance.now() - start).toFixed(0)}ms)`)
        trace(`start '${meta.name}'`)
        const {status, value: project, error} = await Promises.tryCatch(
            ProjectStorage.loadProject(uuid)
                .then(buffer => {
                    trace(`read ${buffer.byteLength} bytes`)
                    return Project.loadAnyVersion(this.#env, buffer)
                }))
        if (status === "rejected") {
            await reportOpenFailure("Could not load project", error)
            return
        }
        trace("decoded and migrated")
        await this.#sampleService.replaceMissingFiles(project.boxGraph, this.#sampleManager)
        trace("samples checked")
        await this.#soundfontService.replaceMissingFiles(project.boxGraph, this.#soundfontManager)
        trace("soundfonts checked")
        await WclapMissing.resolve(project.boxGraph)
        await SameSoundUpdates.apply(project)
        trace("plugins checked")
        const cover = await ProjectStorage.loadCover(uuid)
        trace("cover loaded")
        this.open(new ProjectProfile(uuid, project, meta, cover, true))
        trace("profile installed")
    }

    async exportBundle() {
        return this.#profile.ifSome(async profile => {
            const progressValue = new DefaultObservableValue(0.0)
            const processDialog = RuntimeNotifier.progress({headline: "Bundling Project...", progress: progressValue})
            const {status, value: arrayBuffer, error} = await Promises.tryCatch(
                ProjectBundle.encode(profile, progress => progressValue.setValue(progress)))
            processDialog.terminate()
            if (status === "rejected") {
                if (Errors.isAbort(error)) {return}
                console.warn(error)
                RuntimeNotifier.notify({message: "Export failed.", icon: "Warning"})
                return
            }
            const {status: approveStatus, value: approved} = await Promises.tryCatch(Dialogs.approve({
                headline: "Save Project Bundle",
                message: "",
                approveText: "Save"
            }))
            if (approveStatus === "rejected" || !approved) {return}
            const {status: saveStatus, error: saveError} = await Promises.tryCatch(Files.save(arrayBuffer, {
                suggestedName: `${profile.meta.name}.odb`,
                types: [FilePickerAcceptTypes.ProjectBundleFileType],
                startIn: "desktop"
            }))
            if (saveStatus === "rejected" && !Errors.isAbort(saveError)) {
                console.warn(saveError)
                RuntimeNotifier.notify({message: "Could not export project.", icon: "Warning"})
            }
        })
    }

    async importBundle() {
        if (!await this.approveLosingChanges()) {return}
        try {
            const [file] = await Files.open({types: [FilePickerAcceptTypes.ProjectBundleFileType]})
            const arrayBuffer = await file.arrayBuffer()
            const exclude = this.#profile.map(({uuid}) => uuid).unwrapOrUndefined()
            const profile = await ProjectBundle.decode(this.#env, arrayBuffer, exclude)
            await this.replaceMissingFiles(profile.project)
            await SameSoundUpdates.apply(profile.project)
            this.open(profile)
        } catch (error) {
            if (!Errors.isAbort(error)) {await reportOpenFailure("Could not load project", error)}
        }
    }

    async saveFile() {
        this.#profile.ifSome(async profile => {
            const arrayBuffer = profile.project.toArrayBuffer() as ArrayBuffer
            try {
                const fileName = await Files.save(arrayBuffer, {
                    suggestedName: "project.od",
                    types: [FilePickerAcceptTypes.ProjectFileType]
                })
                RuntimeNotifier.notify({message: `Project '${fileName}' saved successfully!`, icon: "Checkbox"})
            } catch (error) {
                if (!Errors.isAbort(error)) {
                    console.warn(error)
                    RuntimeNotifier.notify({message: "Could not save project.", icon: "Warning"})
                }
            }
        })
    }

    async loadFile() {
        if (!await this.approveLosingChanges()) {return}
        try {
            const [file] = await Files.open({
                types: [
                    FilePickerAcceptTypes.ProjectFileType, FilePickerAcceptTypes.JsonFileType
                ]
            })
            if (file.name.endsWith(".json")) {
                console.debug("importing json file")
                const jsonString = await file.text()
                const json = JSON.parse(jsonString)
                console.debug("parsed json", json)
                const boxGraph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
                const names = Object.entries(Object(json)).map(([_, box]) => String(Reflect.get(Object(box), "name")))
                await PluginResolver.resolveNamed(names.map(name => PluginBindings.versioned(name)), () => Option.None)
                boxGraph.fromJSON(Object.fromEntries(Object.entries(Object(json)).map(([uuid, box]) =>
                    [uuid, {...Object(box), name: PluginBindings.versioned(String(Reflect.get(Object(box), "name")))}])), false)
                boxGraph.debugBoxes()
                const mandatoryBoxes = ProjectSkeleton.findMandatoryBoxes(boxGraph)
                const skeleton: ProjectSkeleton = {boxGraph, mandatoryBoxes}
                await PluginLoader.ensure(PluginLoader.keysOf(boxGraph.boxes().map(box => box.name)))
                await ProjectMigration.migrate(this.#env, skeleton)
                boxGraph.verifyPointers()
                const project = Project.fromSkeleton(this.#env, skeleton, false)
                this.open(new ProjectProfile(UUID.generate(), project, ProjectMeta.init(file.name), Option.None))
            } else {
                const project = await Project.loadAnyVersion(this.#env, await file.arrayBuffer())
                await SameSoundUpdates.apply(project)
                this.open(new ProjectProfile(UUID.generate(), project, ProjectMeta.init(file.name), Option.None))
            }
        } catch (error) {
            if (!Errors.isAbort(error)) {
                console.warn(error)
                RuntimeNotifier.notify({message: "Could not load JSON.", icon: "Warning"})
            }
        }
    }

    // a project as it was before an update of a plugin, as one of its own
    async openCopy({id, name}: ProjectCopies.Copy): Promise<void> {
        if (!await this.approveLosingChanges()) {return}
        const loaded = await Promises.tryCatch(ProjectCopies.read(id).then(bytes => Project.loadAnyVersion(this.#env, bytes)))
        if (loaded.status === "rejected") {return reportOpenFailure("Could not go back", loaded.error)}
        const title = `${name} (before update)`
        this.setProject(loaded.value, title)
        // the project brings its own name
        this.#profile.ifSome(profile => profile.updateMetaData("name", title))
    }

    setProject(project: Project, name: string): void {
        this.#profile.wrap(new ProjectProfile(UUID.generate(), project, ProjectMeta.init(name), Option.None))
    }
}