import {
    EmptyExec, Errors, int, isDefined, isRecord, Option, Optional, Procedure, Provider, RuntimeNotifier, Terminable, Terminator, tryCatch,
    UUID
} from "@opendaw/lib-std"
import {AnimationFrame, Clipboard, deferNextFrame} from "@opendaw/lib-dom"
import {Address, Box, DeviceSchemaBox, Field, InstrumentDeviceSchemaBox, PointerField} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {AudioFileBox} from "@opendaw/studio-boxes"
import {
    AudioFileBoxAdapter, AutomatableParameterFieldAdapter, NoteStreamReceiver, PluginCatalogue, PluginDeviceAdapter, PluginDevices,
    PluginEditorContext, PluginPresetPart, Sample
} from "@opendaw/studio-adapters"
import {ClipboardEntry, ClipboardManager, PluginPackages} from "@opendaw/studio-core"
import {FrameProtocol} from "@opendaw/plugin-frame"
import {StudioService} from "@/service/StudioService"
import {PatternSwitch} from "@/ui/devices/PatternSwitch"
import {PluginClipboard} from "@/ui/plugins/PluginClipboard"
import {PluginPresetChoice} from "@/ui/plugins/PluginPresetChoice"
import {PluginProjectQueries} from "@/ui/plugins/PluginProjectQueries"
import {GrooveMenus} from "@/ui/grooves/GrooveMenus"
import {Dialogs} from "@/ui/components/dialogs"
import {AnyDragData} from "@/ui/AnyDragData"
import {DragAndDrop} from "@/ui/DragAndDrop"
import {SampleSelector, SampleSelectStrategy} from "@/ui/devices/SampleSelector"
import {RecordSampleDialog} from "@/ui/recording/RecordSampleDialog"
import {SampleLibraryMenu} from "@/ui/devices/SampleLibraryMenu"
import {SoundfontImport} from "@/ui/browse/SoundfontImport"
import {PluginServices} from "@/ui/plugins/PluginServices"
import {PluginEditorMenus} from "@/ui/plugins/PluginEditorMenus"
import {PluginFrameSoundfonts} from "@/ui/plugins/PluginFrameSoundfonts"
import {PluginFrameNamModels} from "@/ui/plugins/PluginFrameNamModels"
import {PluginFrameGrooveEditors} from "@/ui/plugins/PluginFrameGrooveEditors"
import {EditorWorkers} from "@/ui/devices/EditorWorkers"
import {resolveSidechainLabel, SidechainSource, sidechainSources} from "@/ui/devices/SidechainButton"

type Construct = {
    readonly service: StudioService
    readonly adapter: PluginDeviceAdapter
    readonly box: DeviceSchemaBox
    readonly send: Procedure<FrameProtocol.HostMessage>
    // the device box and the plugin's own boxes pointing into it
    readonly members: Provider<Iterable<Box>>
}

const isGroove = (pointer: PointerField): pointer is PointerField<Pointers.Groove> => pointer.pointerType === Pointers.Groove
type AudioWatch = { readonly pointer: PointerField<Pointers.AudioFile>, readonly subscription: Terminable }

export class PluginFrameProject implements Terminable {
    static readonly #MAX_STREAMS = 256
    static readonly #MAX_WATCHED = 32
    static readonly #MAX_JSON = 1 << 20
    static readonly #MAX_NOTES = 1 << 16
    static readonly #MAX_AUDITIONS = 128
    static readonly #MAX_TEXT = 4096
    static readonly #MAX_WORKERS = 4
    static readonly #MAX_CALLS = 64
    static readonly #MAX_RESULT_BYTES = 1 << 26
    static readonly #MAX_FILE_BYTES = 1 << 28
    static readonly #MAX_NAME = 256

    readonly #service: StudioService
    readonly #adapter: PluginDeviceAdapter
    readonly #box: DeviceSchemaBox
    readonly #send: Procedure<FrameProtocol.HostMessage>
    readonly #members: Provider<Iterable<Box>>
    readonly #terminator: Terminator
    readonly #streams: Map<int, Terminable>
    readonly #watched: Map<string, string>
    readonly #reads: Map<int, { readonly entry: Option<ClipboardEntry>, readonly menu: boolean }>
    readonly #audioSent: Map<string, string>
    readonly #audioWatches: Map<string, AudioWatch>
    readonly #auditions: Map<int, Terminable>
    readonly #workers: Map<int, PluginEditorContext.WasmWorker>
    readonly #calls: Map<int, AbortController>
    readonly #notes: { watch: Option<Terminable> }
    // the studio's last drag: a drop in the frame arrives after the studio may have ended it
    readonly #drag: { last: Option<AnyDragData>, sent: string }
    readonly #libraries: Map<string, { readonly key: string, readonly path: ReadonlyArray<string>, sent: string }>
    readonly #soundfonts: PluginFrameSoundfonts
    readonly #namModels: PluginFrameNamModels
    readonly #grooveEditors: PluginFrameGrooveEditors
    readonly #last: { unit: string, preset: string, grooves: string, sidechains: string, clipboard: Optional<ClipboardEntry> }
    readonly #selects: { open: int }
    readonly #waiting: { count: int }

    constructor({service, adapter, box, send, members}: Construct) {
        this.#service = service
        this.#adapter = adapter
        this.#box = box
        this.#send = send
        this.#members = members
        this.#terminator = new Terminator()
        this.#streams = new Map()
        this.#watched = new Map()
        this.#reads = new Map()
        this.#audioSent = new Map()
        this.#audioWatches = new Map()
        this.#auditions = new Map()
        this.#workers = new Map()
        this.#calls = new Map()
        this.#notes = {watch: Option.None}
        this.#drag = {last: Option.None, sent: ""}
        this.#libraries = new Map()
        this.#soundfonts = new PluginFrameSoundfonts(service, send, key => this.#fieldAt(key))
        this.#namModels = new PluginFrameNamModels(service, send, key => this.#fieldAt(key))
        this.#grooveEditors = new PluginFrameGrooveEditors(service, send,
            key => Option.wrap(this.#groovePointers().find(pointer => pointer.address.toString() === key)))
        this.#last = {unit: "", preset: "", grooves: "", sidechains: "", clipboard: undefined}
        this.#selects = {open: 0}
        this.#waiting = {count: 0}
        const {project} = service
        const {engine, timelineBox, timelineBoxAdapter: {keyTrack, chordTrack}, boxGraph} = project
        const transport = (): void => send({
            type: "transport", isPlaying: engine.isPlaying.getValue(), position: engine.position.getValue(),
            bpm: timelineBox.bpm.getValue(), nextBar: PatternSwitch.at(project).unwrapOrUndefined()
        })
        const keys = (): void => send({
            type: "keys", enabled: keyTrack.enabled, key: keyTrack.storageKey,
            events: keyTrack.events.asArray().map(({position, key}) => ({position, key}))
        })
        const chords = (): void => send({
            type: "chords", enabled: chordTrack.enabled,
            events: chordTrack.events.asArray().map(event =>
                ({position: event.position, complete: event.complete, chord: chordTrack.resolve(event).unwrapOrUndefined()}))
        })
        const tempo = (): void => send({
            type: "tempo", bpm: timelineBox.bpm.getValue(),
            events: project.timelineBoxAdapter.tempoTrackEvents.map(collection => collection.events.asArray()
                .map(({position, index, value, interpolation}) => ({position, index, value, interpolation}))).unwrapOrUndefined()
        })
        const updated = deferNextFrame(() => {
            this.#sendUnit()
            this.#sendGrooves()
            this.#sendSidechains()
            send({type: "updated"})
        })
        transport()
        keys()
        chords()
        tempo()
        this.#sendUnit()
        send({type: "presets", list: PluginPresetChoice.list(box)})
        this.#sendPreset()
        this.#sendGrooves()
        this.#sendSidechains()
        this.sendAudioFiles()
        this.#terminator.ownAll(
            project.tempoMap.subscribe(tempo),
            timelineBox.bpm.subscribe(tempo),
            engine.isPlaying.subscribe(transport),
            engine.position.subscribe(transport),
            timelineBox.bpm.subscribe(transport),
            keyTrack.subscribe(() => {
                keys()
                chords()
            }),
            chordTrack.subscribe(chords),
            boxGraph.subscribeToAllUpdates({onUpdate: () => updated.request()}),
            updated,
            PluginPresetChoice.subscribe(project, box, () => this.#sendPreset()),
            AnimationFrame.add(() => this.#relayClipboard()),
            AnimationFrame.add(() => {
                this.sendAudioFiles()
                this.#sendDrag()
                this.#sendLibraries()
                this.#soundfonts.send()
                this.#namModels.send()
                this.#grooveEditors.send()
            }),
            this.#soundfonts,
            this.#namModels,
            this.#grooveEditors,
            Terminable.create(() => {
                this.#streams.forEach(stream => stream.terminate())
                this.#streams.clear()
                this.#audioWatches.forEach(({subscription}) => subscription.terminate())
                this.#audioWatches.clear()
                this.#auditions.forEach(audition => audition.terminate())
                this.#auditions.clear()
                this.#notes.watch.ifSome(watch => watch.terminate())
                this.#notes.watch = Option.None
                this.#calls.forEach(controller => controller.abort())
                this.#calls.clear()
                this.#workers.forEach(worker => worker.terminate())
                this.#workers.clear()
            }))
    }

    // answers the frame's project requests, false for any other message
    receive(message: FrameProtocol.FrameMessage): boolean {
        if (this.#soundfonts.receive(message) || this.#namModels.receive(message)
            || this.#grooveEditors.receive(message)) {return true}
        switch (message.type) {
            case "stream-open":
                this.#openStream(message)
                return true
            case "stream-close":
                this.#streams.get(message.id)?.terminate()
                this.#streams.delete(message.id)
                return true
            case "groove-choose": {
                const {key, path} = message
                if (!Array.isArray(path) || path.length > 8) {return true}
                Option.wrap(this.#groovePointers().find(pointer => pointer.address.toString() === key)).ifSome(pointer => {
                    const pick = (entries: ReadonlyArray<PluginEditorContext.MenuEntry>, depth: int): void => {
                        const entry = entries.at(Number(path[depth]))
                        if (!isDefined(entry)) {return}
                        if (depth === path.length - 1) {return entry.action?.()}
                        if (isDefined(entry.children)) {pick(entry.children(), depth + 1)}
                    }
                    pick(GrooveMenus.choiceEntries(this.#service.project, [pointer]), 0)
                })
                return true
            }
            case "automation":
                this.#parameterOf(message.key).ifSome(parameter => PluginProjectQueries.automate(this.#service.project,
                    this.#adapter.audioUnitBoxAdapter(), parameter, message.create === true))
                return true
            case "override": {
                const {key, value} = message
                if (!Number.isInteger(key) || key < 0) {return true}
                if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) {
                    this.#service.project.engine.overrideDeviceField(this.#box.address.uuid, key, value)
                }
                return true
            }
            case "audition":
                this.#audition(message)
                return true
            case "audition-stop":
                this.#auditions.get(message.id)?.terminate()
                this.#auditions.delete(message.id)
                return true
            case "preview-sample":
                Option.wrap(this.#pointersOf(PluginDevices.isAudioFile).find(pointer => pointer.address.toString() === message.key))
                    .flatMap(pointer => pointer.targetVertex)
                    .ifSome(({box: target}) => this.#service.samplePlayback.toggle(UUID.toString(target.address.uuid)))
                return true
            case "stop-preview":
                this.#service.samplePlayback.eject()
                return true
            case "preset-step":
                PluginPresetChoice.step(this.#service.project, this.#box, message.direction === -1 ? -1 : 1)
                return true
            case "preset-choose":
                PluginPresetChoice.choose(this.#service.project, this.#box, Number(message.index))
                return true
            case "preset-reset":
                PluginPresetChoice.reset(this.#service.project, this.#box)
                return true
            case "preset-mix":
                this.#mixPresets(message.parts)
                return true
            case "undo":
                this.#service.project.editing.undo()
                return true
            case "save-preset":
                this.#savePreset(message)
                return true
            case "notes-watch":
                this.#watchNotes(message.watch === true)
                return true
            case "select":
                this.#select(message)
                return true
            case "sample-drop":
                this.#sampleDrop(message)
                return true
            case "sample-target":
                this.#sampleTarget(message)
                return true
            case "sample-source":
                Option.wrap(this.#pointersOf(PluginDevices.isAudioFile).find(pointer => pointer.address.toString() === message.key))
                    .flatMap(pointer => pointer.targetVertex)
                    .ifSome(({box: target}) => {
                        if (target instanceof AudioFileBox) {DragAndDrop.begin(PluginProjectQueries.dragSample(this.#service.project, target))}
                    })
                return true
            case "library-watch": {
                const {key, path} = message
                if (!Array.isArray(path) || path.length > 8 || !path.every(name => typeof name === "string")) {return true}
                if (this.#libraries.size >= 16) {return true}
                // only openDAW's own plugins may browse the sample library
                if (!this.#isStock()) {
                    this.#send({type: "library", key, path: path.join("/"), entries: [{label: "Not available", selectable: false}]})
                    return true
                }
                this.#libraries.set(`${key}|${path.join("/")}`, {key, path, sent: ""})
                return true
            }
            case "library-choose": {
                const {key, path, choice} = message
                const library = this.#libraries.get(`${key}|${path}`)
                if (!isDefined(library)) {return true}
                this.#libraryEntry(library.key, library.path).ifSome(({children}) => {
                    if (isDefined(children)) {PluginEditorMenus.pick(children(), choice)}
                })
                return true
            }
            case "sample-frames": {
                const {id, key} = message
                const answer = (frames: FrameProtocol.HostMessage & { type: "frames" }): void => this.#send(frames)
                this.#audioPointer(key).match({
                    none: () => answer({type: "frames", id, frames: undefined}),
                    some: pointer => this.#wait(PluginServices.sampleFrames(this.#service.project, pointer)).then(data => answer({
                        type: "frames", id, frames: data.map(({sampleRate, numberOfFrames, frames}) =>
                            ({sampleRate, numberOfFrames, channels: frames.map(channel => new Float32Array(channel))})).unwrapOrUndefined()
                    }))
                })
                return true
            }
            case "import-sample":
            case "import-files":
            case "file-samples":
            case "record-sample":
                this.#services(message)
                return true
            case "read-soundfont":
                this.#readSoundfont(message)
                return true
            case "open-files":
            case "save-file":
                this.#pickFiles(message)
                return true
            case "worker-start":
            case "worker-call":
            case "worker-abort":
            case "worker-end":
                this.#worker(message)
                return true
            case "audio-file-watch":
                this.#watchAudioFile(message)
                return true
            case "export-notes":
                this.#exportNotes(message)
                return true
            case "clipboard-watch":
                if (typeof message.entryType === "string" && this.#watched.size < PluginFrameProject.#MAX_WATCHED) {
                    this.#watched.set(this.#typeOf(message.entryType), message.entryType)
                    this.#last.clipboard = undefined
                }
                return true
            case "clipboard-write": {
                if (typeof message.entryType !== "string" || typeof message.json !== "string"
                    || message.json.length > PluginFrameProject.#MAX_JSON) {return true}
                ClipboardManager.write({type: this.#typeOf(message.entryType), data: new TextEncoder().encode(message.json).buffer, count: 1})
                return true
            }
            case "clipboard-read":
                this.#readClipboard(message)
                return true
            case "clipboard-result":
                this.#reads.get(message.id)?.entry.ifSome(entry => {
                    if (message.pasted === true) {ClipboardManager.notifyPasted(entry)}
                })
                if (message.pasted !== true && this.#reads.get(message.id)?.menu === true) {
                    RuntimeNotifier.notify({message: "The clipboard holds no pattern", icon: "Warning"})
                }
                this.#reads.delete(message.id)
                return true
            case "bytes-write":
                if (typeof message.entryType === "string" && message.data instanceof ArrayBuffer
                    && message.data.byteLength <= PluginClipboard.MAX_BYTES) {
                    Clipboard.writeText(ClipboardManager.encode({type: this.#typeOf(message.entryType), data: message.data, count: 1}))
                }
                return true
            case "bytes-read": {
                const {id} = message
                if (typeof message.entryType !== "string") {return true}
                const entryType = this.#typeOf(message.entryType)
                this.#wait(Option.async(Clipboard.readText())).then(text => this.#send({
                    type: "bytes", id, data: text.flatMap(ClipboardManager.decode)
                        .flatMap(entry => entry.type === entryType && entry.data instanceof ArrayBuffer
                            ? Option.wrap(entry.data) : Option.None).unwrapOrUndefined()
                }))
                return true
            }
            default:
                return false
        }
    }

    terminate(): void {this.#terminator.terminate()}

    // the select dialogs open
    get modals(): int {return this.#selects.open}

    // the requests the studio still answers: a select or file dialog, a sample or clipboard read, an import of files
    get waiting(): int {return this.#selects.open + this.#waiting.count}

    // the calls to the plugin's editor workers still running
    get computing(): int {return this.#calls.size}

    #wait<T>(promise: Promise<T>): Promise<T> {
        this.#waiting.count++
        return promise.finally(() => this.#waiting.count--)
    }

    // whether the frame may refer the sidechain pointer at `pointer` to `target`: one of the sources the studio offers
    offers(pointer: Address, target: Address): boolean {
        const deviceHost = this.#adapter.deviceHost()
        const contains = (sources: ReadonlyArray<SidechainSource>, depth: int): boolean => depth < 8 && sources.some(source =>
            source.type === "source" ? source.address.equals(target)
                : source.type === "group" ? contains(source.children(), depth + 1) : false)
        return this.#pointersOf(PluginDevices.isSideChain).some(field => field.address.equals(pointer))
            && contains(sidechainSources(this.#service.project.rootBoxAdapter, deviceHost), 0)
    }

    #sendPreset(): void {
        const message: FrameProtocol.HostMessage = {type: "preset", current: PluginPresetChoice.current(this.#box).unwrapOrUndefined()}
        const json = JSON.stringify(message)
        if (json === this.#last.preset) {return}
        this.#last.preset = json
        this.#send(message)
    }

    #mixPresets(parts: unknown): void {
        const isPart = (part: unknown): part is PluginPresetPart => isRecord(part) && typeof part.index === "number"
            && Array.isArray(part.paths) && part.paths.length <= PluginFrameProject.#MAX_TEXT && part.paths.every(path => typeof path === "string")
        if (!Array.isArray(parts) || parts.length > 64 || !parts.every(isPart)) {return}
        PluginPresetChoice.mix(this.#service.project, this.#box, parts)
    }

    #sendUnit(): void {
        const unit = this.#adapter.audioUnitBoxAdapter()
        const message: FrameProtocol.Unit = {
            type: "unit",
            noteNames: Array.from({length: 128}, (_, note) => PluginProjectQueries.noteName(unit, note).unwrapOrUndefined()),
            hasNotesTrack: PluginProjectQueries.hasNotesTrack(unit),
            selectedNotes: PluginProjectQueries.selectedNotes(this.#service.project, this.#isStock() ? undefined : unit).unwrapOrUndefined(),
            automated: this.#parameters().filter(parameter => PluginProjectQueries.isAutomated(unit, parameter))
                .map(parameter => FrameProtocol.keyOf(parameter.field.address.fieldKeys)),
            padKey: PluginProjectQueries.padKey(this.#adapter.deviceHost()).unwrapOrUndefined()
        }
        const json = JSON.stringify(message)
        if (json === this.#last.unit) {return}
        this.#last.unit = json
        this.#send(message)
    }

    #parameters(): ReadonlyArray<AutomatableParameterFieldAdapter> {
        return [...this.#adapter.parameters.knobs, ...this.#adapter.parameters.switches]
    }

    #parameterOf(key: unknown): Option<AutomatableParameterFieldAdapter> {
        return Option.wrap(this.#parameters().find(parameter => FrameProtocol.keyOf(parameter.field.address.fieldKeys) === key))
    }

    #audioPointer(key: unknown): Option<PointerField<Pointers.AudioFile>> {
        return Option.wrap(this.#pointersOf(PluginDevices.isAudioFile).find(pointer => pointer.address.toString() === key))
    }

    #sendDrag(): void {
        const current = DragAndDrop.current()
        if (current.nonEmpty()) {this.#drag.last = current}
        const kind: FrameProtocol.DragKind = current.mapOr(data =>
            data.type === "sample" ? "sample" : data.type === "soundfont" ? "soundfont" : "other", "none")
        const soundfonts = this.#box instanceof InstrumentDeviceSchemaBox && PluginPackages.byBoxType(this.#box.name)
            .mapOr(({manifest: {accepts}}) => (accepts ?? []).includes("soundfont"), false)
        const sent = `${kind}:${soundfonts}`
        if (sent === this.#drag.sent) {return}
        this.#drag.sent = sent
        this.#send({type: "drag", kind, soundfonts})
    }

    // samples dropped on a frame's drop target: files imported, else the studio's drag
    #sampleDrop({id, files}: Extract<FrameProtocol.FrameMessage, { type: "sample-drop" }>): void {
        const answer = (samples: ReadonlyArray<Sample>): void => this.#send({type: "drop-samples", id, samples})
        if (Array.isArray(files) && files.length > 0) {
            if (!this.#isFiles(files)) {return answer([])}
            PluginServices.create(this.#service).importFiles(files.slice(0, 256)).then(answer, (reason: unknown) => {
                answer([])
                throw reason
            })
            return
        }
        this.#drag.last.match({
            none: () => answer([]),
            some: data => {
                if (data.type === "sample") {return answer([data.sample])}
                answer([])
                if (data.type === "soundfont" && this.#box instanceof InstrumentDeviceSchemaBox) {
                    SoundfontImport.run(this.#service, data.soundfont, Option.wrap(this.#box))
                }
            }
        })
    }

    #sampleTarget({key, action, files}: Extract<FrameProtocol.FrameMessage, { type: "sample-target" }>): void {
        this.#audioPointer(key).ifSome(pointer => {
            const selector = new SampleSelector(this.#service, SampleSelectStrategy.forDeviceFile(pointer))
            switch (action) {
                case "browse":
                    return void selector.browse()
                case "record":
                    return void selector.record().then(EmptyExec, console.warn)
                case "remove":
                    return selector.replaceSample(Option.None)
                case "drop":
                    if (Array.isArray(files) && files.length > 0) {
                        if (this.#isFiles(files)) {selector.dropFiles(files.slice(0, 256))}
                        return
                    }
                    return this.#drag.last.ifSome(data => {if (data.type === "sample") {selector.newSample(data.sample)}})
            }
        })
    }

    #libraryEntry(key: string, path: ReadonlyArray<string>): Option<PluginEditorContext.MenuEntry> {
        return this.#audioPointer(key).map(pointer => SampleLibraryMenu.entryOf(this.#service, pointer, path))
    }

    // the sample library's folders the frame shows, sent again when they load or the pointer's sample changes
    #sendLibraries(): void {
        this.#libraries.forEach(library => this.#libraryEntry(library.key, library.path).ifSome(({children}) => {
            const entries = isDefined(children) ? PluginEditorMenus.dataOf(children()) : []
            const json = JSON.stringify(entries)
            if (json === library.sent) {return}
            library.sent = json
            this.#send({type: "library", key: library.key, path: library.path.join("/"), entries})
        }))
    }

    // the sample services, a failure goes back to the frame as its error
    #pickFiles(message: Extract<FrameProtocol.FrameMessage, { type: "open-files" | "save-file" }>): void {
        const {id} = message
        const services = PluginServices.create(this.#service)
        const types = PluginServices.fileTypes(message.types)
        const fail = (reason: unknown): void => this.#send({
            type: "files-result", id, files: [], name: "", error: String(reason), aborted: Errors.isAbort(reason)
        })
        if (message.type === "open-files") {
            this.#wait(services.openFiles({types, multiple: message.multiple === true}))
                .then(files => this.#send({type: "files-result", id, files, name: "", error: undefined, aborted: false}), fail)
            return
        }
        const {data, suggestedName} = message
        if (!(data instanceof ArrayBuffer)) {return fail("No file")}
        if (data.byteLength > PluginFrameProject.#MAX_FILE_BYTES) {return fail("The file is too large")}
        const suggested = typeof suggestedName === "string" ? suggestedName.slice(0, PluginFrameProject.#MAX_NAME) : undefined
        this.#wait(PluginServices.saveFromFrame(data, {suggestedName: suggested, types}))
            .then(name => this.#send({type: "files-result", id, files: [], name, error: undefined, aborted: false}), fail)
    }

    #readSoundfont({id, data}: Extract<FrameProtocol.FrameMessage, { type: "read-soundfont" }>): void {
        const fail = (reason: unknown): void => this.#send({type: "soundfont", id, bank: undefined, error: String(reason)})
        if (!(data instanceof ArrayBuffer)) {return fail("No soundfont")}
        this.#wait(PluginServices.create(this.#service).readSoundfont(data))
            .then(bank => this.#send({type: "soundfont", id, bank: bank.unwrapOrUndefined(), error: undefined}), fail)
    }

    // the plugin's editor workers run here, a file its manifest does not list fails every call
    #worker(message: Extract<FrameProtocol.FrameMessage, { type: "worker-start" | "worker-call" | "worker-abort" | "worker-end" }>): void {
        switch (message.type) {
            case "worker-start": {
                const {worker, file} = message
                if (!Number.isInteger(worker) || typeof file !== "string" || this.#workers.has(worker)
                    || this.#workers.size >= PluginFrameProject.#MAX_WORKERS) {return}
                const started = tryCatch(() => EditorWorkers.start(this.#box.name, file.slice(0, 256)))
                this.#workers.set(worker, started.status === "success" ? started.value
                    : {call: () => Promise.reject(started.error), terminate: EmptyExec})
                return
            }
            case "worker-call": {
                const {worker, id, method, input, maxResultBytes} = message
                const fail = (reason: unknown): void => this.#send({type: "worker-result", id, output: undefined, error: String(reason)})
                const handle = this.#workers.get(worker)
                if (!Number.isInteger(id) || this.#calls.has(id)) {return}
                if (!isDefined(handle)) {return fail("No worker")}
                if (this.#calls.size >= PluginFrameProject.#MAX_CALLS) {return fail("Too many calls")}
                if (typeof method !== "string" || !(input instanceof ArrayBuffer) || !Number.isInteger(maxResultBytes)
                    || maxResultBytes < 0) {return fail("Invalid call")}
                const controller = new AbortController()
                this.#calls.set(id, controller)
                handle.call(method, input, {
                    maxResultBytes: Math.min(maxResultBytes, PluginFrameProject.#MAX_RESULT_BYTES), signal: controller.signal
                })
                    .then(output => this.#send({type: "worker-result", id, output, error: undefined}),
                        reason => {if (!controller.signal.aborted) {fail(reason)}})
                    .finally(() => this.#calls.delete(id))
                return
            }
            case "worker-abort":
                this.#calls.get(message.id)?.abort()
                return
            case "worker-end":
                this.#workers.get(message.worker)?.terminate()
                this.#workers.delete(message.worker)
                return
        }
    }

    #services(message: Extract<FrameProtocol.FrameMessage, { type: "import-sample" | "import-files" | "file-samples" | "record-sample" }>): void {
        const services = PluginServices.create(this.#service)
        const {id} = message
        const answer = (samples: ReadonlyArray<Sample>): void => this.#send({type: "service-result", id, samples, error: undefined})
        const fail = (reason: unknown): void => this.#send({type: "service-result", id, samples: [], error: String(reason)})
        switch (message.type) {
            case "import-sample":
                if (typeof message.name !== "string" || !(message.data instanceof ArrayBuffer)) {return fail("No sample")}
                if (message.data.byteLength > PluginFrameProject.#MAX_FILE_BYTES) {return fail("The sample is too large")}
                return void this.#wait(services.importSample(message.name.slice(0, PluginFrameProject.#MAX_NAME), message.data))
                    .then(sample => answer([sample]), fail)
            case "import-files": {
                const {files} = message
                if (!this.#isFiles(files)) {return fail("No files")}
                return void this.#wait(services.importFiles(files.slice(0, 256))).then(answer, fail)
            }
            case "file-samples": {
                const {folder, samples} = message
                // only openDAW's own plugins may file samples in the library
                if (!this.#isStock()) {return fail("Not available")}
                if (!Array.isArray(folder) || folder.length > 8
                    || !folder.every(name => typeof name === "string" && name.length <= PluginFrameProject.#MAX_NAME)
                    || !Array.isArray(samples)) {return fail("No folder")}
                const parsed = samples.slice(0, 4096).flatMap(sample => {
                    const result = Sample.safeParse(sample)
                    return result.success && result.data.name.length <= PluginFrameProject.#MAX_NAME ? [result.data] : []
                })
                return void this.#wait(services.fileSamples(folder, parsed)).then(() => answer([]), fail)
            }
            case "record-sample":
                if (!this.#service.hasProfile) {return answer([])}
                return void RecordSampleDialog.open(this.#service).then(recorded => answer(recorded.mapOr(sample => [sample], [])), fail)
        }
    }

    #audition({id, pitch, velocity, duration}: Extract<FrameProtocol.FrameMessage, { type: "audition" }>): void {
        if (!Number.isInteger(pitch) || pitch < 0 || pitch > 127 || typeof velocity !== "number" || !(velocity >= 0 && velocity <= 1)) {return}
        if (isDefined(duration) && !(typeof duration === "number" && Number.isFinite(duration) && duration > 0)) {return}
        if (this.#auditions.has(id) || this.#auditions.size >= PluginFrameProject.#MAX_AUDITIONS) {return}
        const audition = PluginProjectQueries.audition(this.#service.project, this.#adapter.audioUnitBoxAdapter(), pitch, velocity, duration)
        if (!isDefined(duration)) {this.#auditions.set(id, audition)}
    }

    #savePreset({id, uuid, name, description}: Extract<FrameProtocol.FrameMessage, { type: "save-preset" }>): void {
        const valid = [uuid, name, description].every(value => typeof value === "string" && value.length <= PluginFrameProject.#MAX_TEXT)
        if (!valid) {return this.#send({type: "preset-saved", id, error: "The preset is invalid"})}
        PluginProjectQueries.savePreset(this.#box.name, this.#adapter.audioUnitBoxAdapter(), {uuid, name, description})
            .then(() => this.#send({type: "preset-saved", id, error: undefined}),
                (reason: unknown) => this.#send({type: "preset-saved", id, error: String(reason)}))
    }

    #watchNotes(watch: boolean): void {
        this.#notes.watch.ifSome(each => each.terminate())
        this.#notes.watch = Option.None
        if (!watch) {return}
        const unit = this.#adapter.audioUnitBoxAdapter()
        const receiver = new NoteStreamReceiver(this.#service.project.liveStreamReceiver, unit.address)
        const subscription = receiver.subscribe(() => this.#send({
            type: "notes", on: Array.from({length: 128}, (_, key) => key).filter(key => receiver.isNoteOn(key))
        }))
        this.#notes.watch = Option.wrap(Terminable.many(subscription, receiver))
    }

    #select({id, headline, message, choices, okText}: Extract<FrameProtocol.FrameMessage, { type: "select" }>): void {
        if (!Array.isArray(choices)) {return this.#send({type: "select-result", id, index: undefined})}
        const text = (value: unknown): string => typeof value === "string" ? value.slice(0, 1024) : ""
        this.#selects.open++
        Dialogs.select({
            headline: text(headline), message: text(message), okText: typeof okText === "string" ? text(okText) : undefined,
            choices: choices.slice(0, 256).map((choice, index) => ({text: text(choice), value: index}))
        }).then(choice => this.#send({type: "select-result", id, index: choice.unwrapOrUndefined()}),
            () => this.#send({type: "select-result", id, index: undefined}))
            .finally(() => this.#selects.open--)
    }

    // a field of the plugin's boxes by its address
    #fieldAt(key: string): Option<Field> {
        const find = (fields: ReadonlyArray<Field>): Optional<Field> => fields.reduce<Optional<Field>>((found, field) =>
            found ?? (field.address.toString() === key ? field : find(field.fields())), undefined)
        return Option.wrap(find(Array.from(this.#members()).flatMap(member => member.fields())))
    }

    #pointersOf<P extends PointerField>(accept: (field: PointerField) => field is P): ReadonlyArray<P> {
        const found: Array<P> = []
        const visit = (field: Field): void => {
            if (field instanceof PointerField && accept(field)) {found.push(field)}
            field.fields().forEach(visit)
        }
        Array.from(this.#members()).forEach(member => member.fields().forEach(visit))
        return found
    }

    #groovePointers(): ReadonlyArray<PointerField<Pointers.Groove>> {return this.#pointersOf(isGroove)}

    #sendSidechains(): void {
        const {rootBoxAdapter} = this.#service.project
        const deviceHost = this.#adapter.deviceHost()
        const sourceOf = (source: SidechainSource, depth: int): FrameProtocol.SidechainSource => {
            switch (source.type) {
                case "header":
                    return source
                case "group":
                    return {type: "group", label: source.label, children: depth < 8 ? source.children().map(child => sourceOf(child, depth + 1)) : []}
                case "source":
                    return {type: "source", label: source.label, address: source.address.decompose()}
            }
        }
        const sidechains: ReadonlyArray<FrameProtocol.Sidechain> = this.#pointersOf(PluginDevices.isSideChain).map(pointer => {
            const label = resolveSidechainLabel(pointer, rootBoxAdapter, deviceHost)
            return {
                key: pointer.address.toString(), label: label.length > 0 ? label : undefined,
                sources: sidechainSources(rootBoxAdapter, deviceHost).map(source => sourceOf(source, 0))
            }
        })
        const json = JSON.stringify(sidechains, (_key, value: unknown) => value instanceof Int16Array ? Array.from(value) : value)
        if (json === this.#last.sidechains) {return}
        this.#last.sidechains = json
        this.#send({type: "sidechains", sidechains})
    }

    #audioFileOf(pointer: PointerField<Pointers.AudioFile>): Option<AudioFileBoxAdapter> {
        return pointer.targetVertex.flatMap(({box: target}) => target instanceof AudioFileBox
            ? Option.wrap(this.#service.project.boxAdapters.adapterFor(target, AudioFileBoxAdapter)) : Option.None)
    }

    // sent again right before box updates, so a pointer that changes finds its file in the frame
    sendAudioFiles(): void {
        const pointers = this.#pointersOf(PluginDevices.isAudioFile)
        const keys = new Set(pointers.map(pointer => pointer.address.toString()))
        Array.from(this.#audioSent.keys()).forEach(key => {if (!keys.has(key)) {this.#audioSent.delete(key)}})
        pointers.forEach(pointer => {
            const key = pointer.address.toString()
            const file = this.#audioFileOf(pointer)
            const signature = file.mapOr(adapter => `${adapter.address.toString()}:${adapter.fileName}:${adapter.info.nonEmpty()}:${adapter.peaks.nonEmpty()}`, "")
                + `:${pointer.targetVertex.mapOr(({box: target}) => target instanceof AudioFileBox
                    ? target.endInSeconds.getValue() - target.startInSeconds.getValue() : -1, -1)}`
            if (this.#audioSent.get(key) === signature) {return}
            this.#audioSent.set(key, signature)
            this.#send({
                type: "audio-file", key,
                seconds: pointer.targetVertex.flatMap(({box: target}) => target instanceof AudioFileBox
                    ? Option.wrap(target.endInSeconds.getValue() - target.startInSeconds.getValue()) : Option.None).unwrapOrUndefined(),
                name: file.map(adapter => adapter.fileName).unwrapOrUndefined(),
                info: file.flatMap(adapter => adapter.info).map(({numberOfFrames, sampleRate}) => ({numFrames: numberOfFrames, sampleRate}))
                    .unwrapOrUndefined(),
                peaks: file.flatMap(adapter => adapter.peaks).map(({stages, data, numFrames, numChannels}) => ({
                    stages: stages.map(({shift, numPeaks, dataOffset}) => ({shift, numPeaks, dataOffset})),
                    data: data.map(array => array.slice()), numFrames, numChannels
                })).unwrapOrUndefined()
            })
        })
    }

    // the loading states of a pointer's file while the frame watches it, as the studio's subscribeAudioFile reports them
    #watchAudioFile({key, watch}: Extract<FrameProtocol.FrameMessage, { type: "audio-file-watch" }>): void {
        if (watch !== true) {
            this.#audioWatches.get(key)?.subscription.terminate()
            this.#audioWatches.delete(key)
            return
        }
        if (this.#audioWatches.has(key)) {return}
        const pointer = this.#pointersOf(PluginDevices.isAudioFile).find(field => field.address.toString() === key)
        if (!isDefined(pointer)) {return}
        const send = (state: PluginEditorContext.AudioFileState): void => this.#send({type: "audio-file-state", key, state})
        const loading = new Terminator()
        const subscription = pointer.catchupAndSubscribe(() => {
            loading.terminate()
            this.#audioFileOf(pointer).match({
                none: () => send({type: "none"}),
                some: file => {
                    send({type: "file", name: file.fileName})
                    loading.own(file.getOrCreateLoader().subscribe(state => {
                        if (state.type === "loaded") {
                            this.sendAudioFiles()
                            send({type: "loaded", name: file.fileName})
                        } else if (state.type === "progress") {
                            send({type: "progress", progress: state.progress})
                        } else if (state.type === "error") {
                            send({type: "error", reason: state.reason})
                        }
                    }))
                }
            })
        })
        this.#audioWatches.set(key, {pointer, subscription: Terminable.many(subscription, loading)})
    }

    #sendGrooves(): void {
        const {project} = this.#service
        const dataOf = (entries: ReadonlyArray<PluginEditorContext.MenuEntry>): ReadonlyArray<FrameProtocol.MenuData> =>
            entries.map(({label, checked, selectable, separatorBefore, children, action}) => ({
                label, checked, selectable, separatorBefore,
                children: isDefined(children) ? dataOf(children()) : undefined,
                action: isDefined(action) ? 0 : undefined
            }))
        const grooves: ReadonlyArray<FrameProtocol.Groove> = this.#groovePointers().map(pointer => ({
            key: pointer.address.toString(), name: GrooveMenus.nameOf(project, pointer),
            entries: dataOf(GrooveMenus.choiceEntries(project, [pointer]))
        }))
        const json = JSON.stringify(grooves)
        if (json === this.#last.grooves) {return}
        this.#last.grooves = json
        this.#send({type: "grooves", grooves})
    }

    #openStream({id, kind, key}: Extract<FrameProtocol.FrameMessage, { type: "stream-open" }>): void {
        if (this.#streams.has(id) || this.#streams.size >= PluginFrameProject.#MAX_STREAMS) {return}
        if (isDefined(key) && !(Number.isInteger(key) && key >= 0)) {return}
        const {liveStreamReceiver} = this.#service.project
        const address = isDefined(key) ? this.#box.address.append(key) : this.#box.address
        const send = this.#send
        switch (kind) {
            case "integers":
                return void this.#streams.set(id, liveStreamReceiver.subscribeIntegers(address,
                    values => send({type: "stream", id, values: values.slice()})))
            case "floats":
                return void this.#streams.set(id, liveStreamReceiver.subscribeFloats(address,
                    values => send({type: "stream", id, values: values.slice()})))
            case "float":
                return void this.#streams.set(id, liveStreamReceiver.subscribeFloat(address,
                    value => send({type: "stream", id, values: value})))
        }
    }

    #exportNotes({name, duration, notes, target}: Extract<FrameProtocol.FrameMessage, { type: "export-notes" }>): void {
        if (typeof name !== "string" || !Number.isFinite(duration) || duration <= 0 || !Array.isArray(notes)
            || notes.length > PluginFrameProject.#MAX_NOTES) {return}
        const valid = notes.filter(isRecord).flatMap(({position, duration: length, pitch, velocity}): ReadonlyArray<PluginEditorContext.Note> =>
            typeof position === "number" && Number.isFinite(position) && position >= 0
            && typeof length === "number" && Number.isFinite(length) && length > 0
            && typeof pitch === "number" && Number.isInteger(pitch) && pitch >= 0 && pitch <= 127
            && typeof velocity === "number" && velocity >= 0 && velocity <= 1
                ? [{position, duration: length, pitch, velocity}] : [])
        PluginProjectQueries.exportNotes(this.#service, this.#adapter.audioUnitBoxAdapter(), name.slice(0, 256), duration,
            valid, target === "clip" ? "clip" : "region")
    }

    // a menu's paste reads the system clipboard first, a key's paste the studio's entry when the system holds none
    #readClipboard({id, entryType: requested, menu}: Extract<FrameProtocol.FrameMessage, { type: "clipboard-read" }>): void {
        if (typeof requested !== "string") {return}
        const entryType = this.#typeOf(requested)
        this.#wait(Option.async(Clipboard.readText())).then(text => {
            const system = text.flatMap(ClipboardManager.decode)
            const entry = (system.nonEmpty() ? system : ClipboardManager.peek())
                .flatMap(each => each.type === entryType ? Option.wrap(each) : Option.None)
            this.#reads.set(id, {entry, menu: menu === true})
            this.#send({type: "clipboard-data", id, json: entry.map(({data}) => new TextDecoder().decode(data)).unwrapOrUndefined()})
        })
    }

    #typeOf(type: string): string {return PluginClipboard.typeOf(this.#box.name, type)}

    #isStock(): boolean {return PluginCatalogue.stock.some(manifest => manifest.boxType === this.#box.name)}

    #isFiles(files: unknown): files is ReadonlyArray<File> {
        return Array.isArray(files) && files.every(file => file instanceof File && file.size <= PluginFrameProject.#MAX_FILE_BYTES)
    }

    // the studio's clipboard entry, when it is of a watched type, so pastable answers at once
    #relayClipboard(): void {
        const entry = ClipboardManager.peek()
        if (entry.unwrapOrUndefined() === this.#last.clipboard) {return}
        this.#last.clipboard = entry.unwrapOrUndefined()
        entry.ifSome(({type, data}) => {
            const watched = this.#watched.get(type)
            if (isDefined(watched)) {this.#send({type: "clipboard", entryType: watched, json: new TextDecoder().decode(data)})}
        })
    }
}
