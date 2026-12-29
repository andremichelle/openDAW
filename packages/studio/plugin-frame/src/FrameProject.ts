import {
    DefaultObservableValue, Errors, Exec, Func, int, JSONValue, isDefined, Notifier, Option, Optional, panic, Procedure, Provider, Subscription, Terminable,
    Terminator, tryCatch, unitValue
} from "@opendaw/lib-std"
import {Events, Shortcut, ShortcutManager} from "@opendaw/lib-dom"
import {AudioData, EventCollection, Harmony, ppqn, ValueEvent} from "@opendaw/lib-dsp"
import {Address, Field, PointerField} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {Peaks, PeaksPainter, SamplePeaks} from "@opendaw/lib-fusion"
import type {PluginEditorContext, Sample, SoundfontBank} from "@opendaw/studio-adapters"
import {ClipboardPayload} from "@opendaw/plugin-ui"
import {FrameProtocol} from "./FrameProtocol"

type SoundfontState = Extract<FrameProtocol.HostMessage, { type: "soundfont-state" }>
type NamState = Extract<FrameProtocol.HostMessage, { type: "nam-state" }>

type Valid<T> = PluginEditorContext.Valid<T>
type Answer = Extract<FrameProtocol.HostMessage, { type: "select-result" | "frames" | "service-result" | "soundfont" | "files-result" | "worker-result" | "preset-saved" }>
type AudioFile = { readonly data: FrameProtocol.AudioFile, readonly file: Option<PluginEditorContext.AudioFile> }
type Stream = { readonly kind: FrameProtocol.StreamKind, readonly procedure: Procedure<Int32Array | Float32Array | number> }

export class FrameProject {
    readonly isPlaying: DefaultObservableValue<boolean>
    readonly position: DefaultObservableValue<ppqn>
    readonly bpm: DefaultObservableValue<number>

    readonly #send: Procedure<FrameProtocol.FrameMessage>
    readonly #terminator: Terminator
    readonly #updates: Notifier<void>
    readonly #keyNotifier: Notifier<void>
    readonly #chordNotifier: Notifier<void>
    readonly #presets: { list: ReadonlyArray<PluginEditorContext.PresetEntry>, current: Option<PluginEditorContext.Preset>, readonly notifier: Notifier<Option<PluginEditorContext.Preset>> }
    readonly #tempoNotifier: Notifier<void>
    readonly #streams: Map<int, Stream>
    readonly #reads: Map<int, Procedure<Optional<string>>>
    readonly #bytes: Map<int, PromiseWithResolvers<Option<ArrayBufferLike>>>
    readonly #clipboard: Map<string, string>
    readonly #watched: Set<string>
    readonly #shortcuts: ReadonlyMap<string, Shortcut>
    readonly #grooves: Map<string, FrameProtocol.Groove>
    readonly #sidechains: Map<string, FrameProtocol.Sidechain>
    readonly #audioFiles: Map<string, AudioFile>
    // the last states of a watched audio file: the file, then its latest loading state
    readonly #audioStates: Map<string, Array<PluginEditorContext.AudioFileState>>
    readonly #audioObservers: Map<string, Set<Procedure<PluginEditorContext.AudioFileState>>>
    readonly #notes: { on: ReadonlySet<int>, notifier: Notifier<void> }
    readonly #libraries: Map<string, ReadonlyArray<FrameProtocol.MenuData>>
    readonly #soundfonts: Map<string, { state: Optional<SoundfontState>, readonly observer: Procedure<SoundfontState> }>
    readonly #namModels: Map<string, { state: Optional<NamState>, readonly observer: Procedure<NamState> }>
    readonly #grooveEditors: Map<string, { state: Optional<FrameProtocol.GrooveEditor>, readonly observer: Procedure<FrameProtocol.GrooveEditor> }>
    readonly #dialogs: Map<int, Procedure<JSONValue>>
    readonly #requests: Map<int, Procedure<Answer>>
    readonly #state: {
        nextBar: Optional<ppqn>, keys: Omit<FrameProtocol.Keys, "type">, chords: Omit<FrameProtocol.Chords, "type">,
        unit: Omit<FrameProtocol.Unit, "type">, tempo: { bpm: number, events: Option<EventCollection<ValueEvent>> }, ids: int
    }

    constructor(send: Procedure<FrameProtocol.FrameMessage>, shortcuts: FrameProtocol.Init["shortcuts"]) {
        this.isPlaying = new DefaultObservableValue(false)
        this.position = new DefaultObservableValue(0)
        this.bpm = new DefaultObservableValue(120)
        this.#send = send
        this.#terminator = new Terminator()
        this.#updates = new Notifier()
        this.#keyNotifier = new Notifier()
        this.#chordNotifier = new Notifier()
        this.#presets = {list: [], current: Option.None, notifier: new Notifier()}
        this.#tempoNotifier = new Notifier()
        this.#streams = new Map()
        this.#reads = new Map()
        this.#bytes = new Map()
        this.#clipboard = new Map()
        this.#watched = new Set()
        this.#grooves = new Map()
        this.#sidechains = new Map()
        this.#audioFiles = new Map()
        this.#audioStates = new Map()
        this.#audioObservers = new Map()
        this.#notes = {on: new Set(), notifier: new Notifier()}
        this.#libraries = new Map()
        this.#soundfonts = new Map()
        this.#namModels = new Map()
        this.#grooveEditors = new Map()
        this.#dialogs = new Map()
        this.#requests = new Map()
        this.#shortcuts = new Map(shortcuts.flatMap(({id, shortcut}): ReadonlyArray<readonly [string, Shortcut]> =>
            Shortcut.fromJSON(shortcut).mapOr(each => [[id, each]], [])))
        this.#state = {
            nextBar: undefined,
            keys: {enabled: false, key: Harmony.DefaultKey, events: []},
            chords: {enabled: false, events: []},
            unit: {noteNames: [], hasNotesTrack: false, selectedNotes: undefined, automated: [], padKey: undefined},
            tempo: {bpm: 120, events: Option.None},
            ids: 0
        }
        this.#terminator.own(Events.subscribe(document, "keydown", (event: KeyboardEvent) => ShortcutManager.get().handleEvent(event)))
    }

    nextBar(): Option<ppqn> {return Option.wrap(this.#state.nextBar)}

    keyAt(position: ppqn): Harmony.Key {
        const {enabled, key, events} = this.#state.keys
        if (!enabled) {return key}
        return events.findLast(event => event.position <= position)?.key ?? key
    }

    chordAt(position: ppqn): Option<Harmony.Chord> {
        const {enabled, events} = this.#state.chords
        if (!enabled) {return Option.None}
        const event = events.findLast(each => each.position <= position)
        return isDefined(event) && position < event.complete ? Option.wrap(event.chord) : Option.None
    }

    // the tempo at a position, evaluated like the studio's tempo map
    tempoAt(position: ppqn): number {
        const {bpm, events} = this.#state.tempo
        return events.mapOr(collection => ValueEvent.valueAt(collection, position, bpm), bpm)
    }

    subscribeToTempo(observer: Exec): Subscription {return this.#tempoNotifier.subscribe(observer)}
    subscribeToKeys(observer: Exec): Subscription {return this.#keyNotifier.subscribe(observer)}
    subscribeToChords(observer: Exec): Subscription {return this.#chordNotifier.subscribe(observer)}
    subscribeToUpdates(observer: Exec): Subscription {return this.#updates.subscribe(observer)}

    noteName(note: int): Option<string> {return Option.wrap(this.#state.unit.noteNames[note])}

    get presets(): PluginEditorContext.Presets {
        const presets = this.#presets
        return {
            list: () => presets.list,
            current: () => presets.current,
            step: direction => this.#send({type: "preset-step", direction}),
            choose: index => this.#send({type: "preset-choose", index}),
            reset: () => this.#send({type: "preset-reset"}),
            mix: parts => this.#send({type: "preset-mix", parts}),
            catchupAndSubscribe: observer => {
                observer(presets.current)
                return presets.notifier.subscribe(observer)
            }
        }
    }

    // the name of the groove a pointer refers to, "None" without one
    grooveName(pointer: PluginEditorContext.Pointer): string {return this.#grooveOf(pointer).name}

    // the menu choosing the groove of a pointer, the studio triggers the chosen entry
    grooveEntries(pointer: PluginEditorContext.Pointer): ReadonlyArray<PluginEditorContext.MenuEntry> {
        const {key, entries} = this.#grooveOf(pointer)
        const entryOf = (data: FrameProtocol.MenuData, path: ReadonlyArray<int>): PluginEditorContext.MenuEntry => {
            const {label, checked, selectable, separatorBefore, children, action} = data
            return {
                label, checked, selectable, separatorBefore,
                children: isDefined(children) ? () => children.map((child, index) => entryOf(child, [...path, index])) : undefined,
                action: isDefined(action) ? () => this.#send({type: "groove-choose", key, path}) : undefined
            }
        }
        return entries.map((entry, index) => entryOf(entry, [index]))
    }

    sidechainLabel(pointer: PluginEditorContext.Pointer): Option<string> {
        return Option.wrap(this.#sidechainOf(pointer).label)
    }

    // the sources a sidechain pointer can listen to, choosing one refers the replica's pointer and runs `select` in one edit
    sidechainEntries(pointer: PluginEditorContext.Pointer, select: Optional<Exec>, edit: Procedure<Exec>)
        : ReadonlyArray<PluginEditorContext.MenuEntry> {
        const field = FrameProject.#fieldOf(pointer)
        const entryOf = (source: FrameProtocol.SidechainSource): PluginEditorContext.MenuEntry => {
            switch (source.type) {
                case "header":
                    return {label: source.label, header: {icon: "OpenDAW", color: source.color}}
                case "group":
                    return {label: source.label, children: () => source.children.map(entryOf)}
                case "source": {
                    const address = Address.reconstruct(source.address)
                    return {
                        label: source.label, checked: field.targetAddress.mapOr(other => other.equals(address), false),
                        action: () => edit(() => {
                            select?.()
                            field.targetAddress = Option.wrap(address)
                        })
                    }
                }
            }
        }
        return this.#sidechainOf(pointer).sources.map(entryOf)
    }

    audioFileSeconds(pointer: PluginEditorContext.Pointer): Option<number> {
        return this.#audioFileOf(pointer).flatMap(({data: {seconds}}) => Option.wrap(seconds))
    }

    audioFile(pointer: PluginEditorContext.Pointer): Option<PluginEditorContext.AudioFile> {
        return this.#audioFileOf(pointer).flatMap(({file}) => file)
    }

    // the studio loads the file while it is watched and sends its states, a new observer gets the last ones first
    subscribeAudioFile(pointer: PluginEditorContext.Pointer, observer: Procedure<PluginEditorContext.AudioFileState>): Subscription {
        const key = FrameProject.#fieldOf(pointer).address.toString()
        const observers = this.#audioObservers.get(key) ?? new Set()
        if (observers.size === 0) {
            this.#audioObservers.set(key, observers)
            this.#send({type: "audio-file-watch", key, watch: true})
        }
        observers.add(observer)
        this.#audioStates.get(key)?.forEach(state => observer(state))
        return Terminable.create(() => {
            observers.delete(observer)
            if (observers.size > 0) {return}
            this.#audioObservers.delete(key)
            this.#audioStates.delete(key)
            this.#send({type: "audio-file-watch", key, watch: false})
        })
    }

    // a folder of the sample library loading into an audio file pointer, the studio sends its entries once it has them
    libraryMenu(pointer: PluginEditorContext.Pointer, path: ReadonlyArray<string>, separatorBefore: Optional<boolean>)
        : PluginEditorContext.MenuEntry {
        const key = FrameProject.#fieldOf(pointer).address.toString()
        const joined = path.join("/")
        const libraryKey = `${key}|${joined}`
        if (!this.#libraries.has(libraryKey)) {
            this.#libraries.set(libraryKey, [{label: "Loading...", selectable: false}])
            this.#send({type: "library-watch", key, path})
        }
        const entryOf = (data: FrameProtocol.MenuData, choice: ReadonlyArray<int>): PluginEditorContext.MenuEntry => {
            const {label, checked, selectable, children, action} = data
            return {
                label, checked, selectable,
                children: isDefined(children) ? () => children.map((child, index) => entryOf(child, [...choice, index])) : undefined,
                action: isDefined(action) ? () => this.#send({type: "library-choose", key, path: joined, choice}) : undefined
            }
        }
        return {
            label: path.at(-1) ?? "Library", separatorBefore,
            children: () => (this.#libraries.get(libraryKey) ?? []).map((entry, index) => entryOf(entry, [index]))
        }
    }

    // the soundfont panel of a soundfont pointer and its preset field, the studio sends its labels and menus
    subscribeSoundfont(pointer: PluginEditorContext.Pointer, presetIndex: Field,
                       observer: Procedure<SoundfontState>): Subscription {
        const key = FrameProject.#fieldOf(pointer).address.toString()
        if (this.#soundfonts.has(key)) {return panic(`The soundfont of '${key}' is shown already`)}
        this.#soundfonts.set(key, {state: undefined, observer})
        this.#send({type: "soundfont-watch", key, preset: presetIndex.address.toString(), watch: true})
        return Terminable.create(() => {
            this.#soundfonts.delete(key)
            this.#send({type: "soundfont-watch", key, preset: "", watch: false})
        })
    }

    // the entries of a soundfont panel's menu, a choice runs in the studio
    soundfontMenu(pointer: PluginEditorContext.Pointer, menu: FrameProtocol.SoundfontMenu): ReadonlyArray<PluginEditorContext.MenuEntry> {
        const key = FrameProject.#fieldOf(pointer).address.toString()
        const state = this.#soundfonts.get(key)?.state
        if (!isDefined(state)) {return [{label: "Loading...", selectable: false}]}
        return FrameProject.#entriesOf(menu === "presets" ? state.presets : state.soundfonts,
            choice => this.#send({type: "soundfont-choose", key, menu, choice}))
    }

    // the model panel of a Neural Amp Modeler pointer, the studio browses, downloads and sends its labels and menu
    subscribeNamModel(pointer: PluginEditorContext.Pointer, observer: Procedure<NamState>): Subscription {
        const key = FrameProject.#fieldOf(pointer).address.toString()
        if (this.#namModels.has(key)) {return panic(`The model of '${key}' is shown already`)}
        this.#namModels.set(key, {state: undefined, observer})
        this.#send({type: "nam-watch", key, watch: true})
        return Terminable.create(() => {
            this.#namModels.delete(key)
            this.#send({type: "nam-watch", key, watch: false})
        })
    }

    namMenu(pointer: PluginEditorContext.Pointer): ReadonlyArray<PluginEditorContext.MenuEntry> {
        const key = FrameProject.#fieldOf(pointer).address.toString()
        const state = this.#namModels.get(key)?.state
        if (!isDefined(state)) {return [{label: "Loading...", selectable: false}]}
        return FrameProject.#entriesOf(state.menu, choice => this.#send({type: "nam-choose", key, choice}))
    }

    // the groove editor of a groove pointer, the studio sends the groove's settings and curve
    subscribeGrooveEditor(pointer: PluginEditorContext.Pointer, observer: Procedure<FrameProtocol.GrooveEditor>): Subscription {
        const key = FrameProject.#fieldOf(pointer).address.toString()
        if (this.#grooveEditors.has(key)) {return panic(`The groove editor of '${key}' is shown already`)}
        this.#grooveEditors.set(key, {state: undefined, observer})
        this.#send({type: "groove-editor-watch", key, watch: true})
        return Terminable.create(() => {
            this.#grooveEditors.delete(key)
            this.#send({type: "groove-editor-watch", key, watch: false})
        })
    }

    grooveEditorMenu(pointer: PluginEditorContext.Pointer, menu: FrameProtocol.GrooveEditorMenu): ReadonlyArray<PluginEditorContext.MenuEntry> {
        const key = FrameProject.#fieldOf(pointer).address.toString()
        const editor = this.#grooveEditors.get(key)?.state
        if (!isDefined(editor)) {return [{label: "Loading...", selectable: false}]}
        const {chooser, groove} = editor
        const list = menu === "chooser" ? chooser.menu
            : menu === "type" ? groove?.type.menu ?? []
                : menu === "duration" ? groove?.duration?.menu ?? []
                    : groove?.stack?.members ?? []
        return FrameProject.#entriesOf(list, choice => this.#send({type: "groove-editor-choose", key, menu, choice}))
    }

    grooveParameter(pointer: PluginEditorContext.Pointer, slot: string, unit: unitValue, mark: boolean): void {
        this.#send({type: "groove-editor-parameter", key: FrameProject.#fieldOf(pointer).address.toString(), slot, unit, mark})
    }

    grooveMark(pointer: PluginEditorContext.Pointer): void {
        this.#send({type: "groove-editor-mark", key: FrameProject.#fieldOf(pointer).address.toString()})
    }

    grooveNumber(pointer: PluginEditorContext.Pointer, target: "seed" | "offset", value: number): void {
        this.#send({type: "groove-editor-number", key: FrameProject.#fieldOf(pointer).address.toString(), target, value})
    }

    grooveStack(pointer: PluginEditorContext.Pointer, action: FrameProtocol.GrooveStackAction, index: int, target: int): void {
        this.#send({type: "groove-editor-stack", key: FrameProject.#fieldOf(pointer).address.toString(), action, index, target})
    }

    namAction(pointer: PluginEditorContext.Pointer, action: FrameProtocol.NamAction): void {
        this.#send({type: "nam-action", key: FrameProject.#fieldOf(pointer).address.toString(), action})
    }

    sampleFrames(pointer: PluginEditorContext.Pointer): Promise<Option<AudioData>> {
        const key = FrameProject.#fieldOf(pointer).address.toString()
        const {promise, resolve} = Promise.withResolvers<Option<AudioData>>()
        this.#request("frames", id => this.#send({type: "sample-frames", id, key}), answer => {
            resolve(Option.wrap(answer.frames).map(({sampleRate, numberOfFrames, channels}) => {
                const data = AudioData.create(sampleRate, numberOfFrames, channels.length)
                channels.forEach((channel, index) => data.frames[index].set(channel))
                return data
            }))
        })
        return promise
    }

    // the studio's sample services, answered with the samples they made
    services(ask: Procedure<int>): Promise<ReadonlyArray<Sample>> {
        const {promise, resolve, reject} = Promise.withResolvers<ReadonlyArray<Sample>>()
        this.#request("service-result", ask, answer => {
            if (isDefined(answer.error)) {reject(new Error(answer.error))} else {resolve(answer.samples)}
        })
        return promise
    }

    readSoundfont(data: ArrayBuffer): Promise<Option<SoundfontBank.Bank>> {
        const {promise, resolve, reject} = Promise.withResolvers<Option<SoundfontBank.Bank>>()
        this.#request("soundfont", id => this.#send({type: "read-soundfont", id, data}), answer => {
            if (isDefined(answer.error)) {reject(new Error(answer.error))} else {resolve(Option.wrap(answer.bank))}
        })
        return promise
    }

    openFiles({types, multiple}: Parameters<PluginEditorContext.Services["openFiles"]>[0]): Promise<ReadonlyArray<File>> {
        return this.#files(id => this.#send({type: "open-files", id, types: types ?? [], multiple: multiple === true}))
            .then(answer => answer.files)
    }

    saveFile(data: ArrayBuffer, {suggestedName, types}: Parameters<PluginEditorContext.Services["saveFile"]>[1]): Promise<string> {
        return this.#files(id => this.#send({type: "save-file", id, data, suggestedName, types: types ?? []}))
            .then(answer => answer.name)
    }

    // the studio runs the worker, a call aborted here is rejected at once and the studio aborts it too
    wasmWorker(file: string): PluginEditorContext.WasmWorker {
        const worker = this.#state.ids++
        this.#send({type: "worker-start", worker, file})
        return {
            call: (method, input, {maxResultBytes, signal}) => {
                if (signal?.aborted === true) {return Promise.reject(signal.reason)}
                const {promise, resolve, reject} = Promise.withResolvers<ArrayBuffer>()
                const call = {id: -1}
                const abort = (): void => {
                    this.#requests.delete(call.id)
                    this.#send({type: "worker-abort", id: call.id})
                    reject(signal?.reason)
                }
                this.#request("worker-result", id => {
                    call.id = id
                    this.#send({type: "worker-call", worker, id, method, input, maxResultBytes})
                }, answer => {
                    signal?.removeEventListener("abort", abort)
                    if (isDefined(answer.output)) {resolve(answer.output)} else {reject(new Error(answer.error ?? `${file} failed`))}
                })
                signal?.addEventListener("abort", abort, {once: true})
                return promise
            },
            terminate: () => this.#send({type: "worker-end", worker})
        }
    }

    // the studio opens the view `name` in a dialog, what it sends arrives at `receive`
    dialog({headline, icon, growWidth}: PluginEditorContext.DialogHead, name: string, input: JSONValue, receive: Procedure<JSONValue>): void {
        const id = this.#state.ids++
        this.#dialogs.set(id, receive)
        this.#send({type: "dialog", id, name, headline, icon, growWidth: growWidth === true, input})
    }

    isAutomated(key: string): boolean {return this.#state.unit.automated.includes(key)}

    padKey(): Option<int> {return Option.wrap(this.#state.unit.padKey)}

    audition(pitch: int, velocity: number, duration: Optional<ppqn>): Terminable {
        const id = this.#state.ids++
        this.#send({type: "audition", id, pitch, velocity, duration})
        return isDefined(duration) ? Terminable.Empty : Terminable.create(() => this.#send({type: "audition-stop", id}))
    }

    isNoteOn(key: int): boolean {return this.#notes.on.has(key)}

    // the studio sends the sounding notes while anyone listens
    subscribeToNotes(observer: Exec): Subscription {
        if (this.#notes.notifier.isEmpty()) {this.#send({type: "notes-watch", watch: true})}
        const subscription = this.#notes.notifier.subscribe(observer)
        return Terminable.create(() => {
            subscription.terminate()
            if (this.#notes.notifier.isEmpty()) {this.#send({type: "notes-watch", watch: false})}
        })
    }

    savePreset({uuid, name, description}: { readonly uuid: string, readonly name: string, readonly description: string }): Promise<void> {
        const {promise, resolve, reject} = Promise.withResolvers<void>()
        this.#request("preset-saved", id => this.#send({type: "save-preset", id, uuid, name, description}), message => {
            if (isDefined(message.error)) {reject(new Error(message.error))} else {resolve()}
        })
        return promise
    }

    select<T>({headline, message, choices, okText}: {
        readonly headline: string, readonly message: string,
        readonly choices: ReadonlyArray<{ readonly text: string, readonly value: T }>, readonly okText?: string
    }): Promise<Option<T>> {
        const {promise, resolve} = Promise.withResolvers<Option<T>>()
        this.#request("select-result", id => this.#send({type: "select", id, headline, message, choices: choices.map(({text}) => text), okText}),
            answer => {
                resolve(Option.wrap(isDefined(answer.index) ? choices.at(answer.index)?.value : undefined))
            })
        return promise
    }

    selectedNotes(): Option<PluginEditorContext.Notes> {return Option.wrap(this.#state.unit.selectedNotes)}

    // false without a notes track, the studio writes the notes in one edit
    exportNotes(name: string, duration: ppqn, notes: ReadonlyArray<PluginEditorContext.Note>, target?: "region" | "clip"): boolean {
        if (!this.#state.unit.hasNotesTrack) {return false}
        this.#send({type: "export-notes", name, duration, notes, target})
        return true
    }

    stream<V extends Int32Array | Float32Array | number>(kind: FrameProtocol.StreamKind, key: Optional<int>, procedure: Procedure<V>,
                                                         accept: (values: Int32Array | Float32Array | number) => values is V): Subscription {
        const id = this.#state.ids++
        this.#streams.set(id, {kind, procedure: values => {if (accept(values)) {procedure(values)}}})
        this.#send({type: "stream-open", id, kind, key})
        return Terminable.create(() => {
            this.#streams.delete(id)
            this.#send({type: "stream-close", id})
        })
    }

    get clipboard(): PluginEditorContext.Clipboard {
        return {
            write: (type, data) => this.#send({type: "clipboard-write", entryType: type, json: JSON.stringify(data)}),
            install: <T>(element: HTMLElement, type: string, valid: Valid<T>, {canCopy, canPaste, copy, paste}: {
                readonly canCopy: Provider<boolean>, readonly canPaste?: Provider<boolean>,
                readonly copy: Provider<Option<T>>, readonly paste: Procedure<T>
            }): Subscription => Events.subscribe(document, "keydown", (event: KeyboardEvent) => {
                if (Events.isTextInput(document.activeElement)) {return}
                if (!element.contains(document.activeElement) && document.activeElement !== document.body) {return}
                if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) {return}
                if (event.key === "c" && canCopy()) {
                    copy().ifSome(value => {
                        event.preventDefault()
                        event.stopImmediatePropagation()
                        this.clipboard.write(type, value)
                    })
                } else if (event.key === "v") {
                    event.preventDefault()
                    event.stopImmediatePropagation()
                    this.#read(type, false, json => this.#decode(json, valid).mapOr(value => {
                        if (!(canPaste?.() ?? true)) {return false}
                        paste(value)
                        return true
                    }, false))
                }
            }),
            pastable: <T>(type: string, valid: Valid<T>): boolean => {
                this.#watch(type)
                return this.#decode(this.#clipboard.get(type), valid).nonEmpty()
            },
            paste: <T>(type: string, valid: Valid<T>, apply: Procedure<T>): void => this.#read(type, true, json =>
                this.#decode(json, valid).mapOr(value => {
                    apply(value)
                    return true
                }, false)),
            matches: ClipboardPayload.sameShape,
            writeBytes: (type, data) => {
                const copy = new Uint8Array(data.byteLength)
                copy.set(new Uint8Array(data))
                this.#send({type: "bytes-write", entryType: type, data: copy.buffer})
                return Promise.resolve()
            },
            readBytes: type => {
                const id = this.#state.ids++
                const resolvers = Promise.withResolvers<Option<ArrayBufferLike>>()
                this.#bytes.set(id, resolvers)
                this.#send({type: "bytes-read", id, entryType: type})
                return resolvers.promise
            }
        }
    }

    get shortcuts(): PluginEditorContext.Shortcuts {
        return {
            on: (element, id, action) => {
                const shortcut = this.#shortcuts.get(id) ?? panic(`The plugin declares no shortcut '${id}'`)
                const context = ShortcutManager.get().createContext(element, "plugin", 1)
                context.register(shortcut, action)
                return context
            }
        }
    }

    // answers the studio's project messages, false for any other message
    receive(message: FrameProtocol.HostMessage): boolean {
        switch (message.type) {
            case "transport": {
                this.#state.nextBar = message.nextBar
                this.isPlaying.setValue(message.isPlaying)
                this.position.setValue(message.position)
                this.bpm.setValue(message.bpm)
                return true
            }
            case "keys": {
                const {enabled, key, events} = message
                this.#state.keys = {enabled, key, events}
                this.#keyNotifier.notify()
                return true
            }
            case "chords": {
                const {enabled, events} = message
                this.#state.chords = {enabled, events}
                this.#chordNotifier.notify()
                return true
            }
            case "tempo": {
                const events = Option.wrap(message.events).map(list => {
                    const collection = EventCollection.create<ValueEvent>(ValueEvent.Comparator)
                    list.forEach(({position, index, value, interpolation}) =>
                        collection.add({type: "value-event", position, index, value, interpolation}))
                    return collection
                })
                this.#state.tempo = {bpm: message.bpm, events}
                this.#tempoNotifier.notify()
                return true
            }
            case "presets":
                this.#presets.list = message.list
                this.#presets.notifier.notify(this.#presets.current)
                return true
            case "preset":
                this.#presets.current = Option.wrap(message.current)
                this.#presets.notifier.notify(this.#presets.current)
                return true
            case "unit": {
                const {noteNames, hasNotesTrack, selectedNotes, automated, padKey} = message
                this.#state.unit = {noteNames, hasNotesTrack, selectedNotes, automated, padKey}
                return true
            }
            case "dialog-output":
                this.#dialogs.get(message.id)?.(message.value)
                return true
            case "library":
                this.#libraries.set(`${message.key}|${message.path}`, message.entries)
                return true
            case "groove-editor": {
                const panel = this.#grooveEditors.get(message.key)
                if (!isDefined(panel)) {return true}
                panel.state = message.editor
                panel.observer(message.editor)
                return true
            }
            case "nam-state": {
                const panel = this.#namModels.get(message.key)
                if (!isDefined(panel)) {return true}
                panel.state = message
                panel.observer(message)
                return true
            }
            case "soundfont-state": {
                const panel = this.#soundfonts.get(message.key)
                if (!isDefined(panel)) {return true}
                panel.state = message
                panel.observer(message)
                return true
            }
            case "notes":
                this.#notes.on = new Set(message.on)
                this.#notes.notifier.notify()
                return true
            case "select-result":
            case "frames":
            case "service-result":
            case "soundfont":
            case "files-result":
            case "worker-result":
            case "preset-saved": {
                const answer = this.#requests.get(message.id)
                this.#requests.delete(message.id)
                answer?.(message)
                return true
            }
            case "grooves":
                this.#grooves.clear()
                message.grooves.forEach(groove => this.#grooves.set(groove.key, groove))
                return true
            case "sidechains":
                this.#sidechains.clear()
                message.sidechains.forEach(sidechain => this.#sidechains.set(sidechain.key, sidechain))
                return true
            case "audio-file": {
                const {key, name, info, peaks} = message
                const decoded = Option.wrap(peaks).map(({stages, data, numFrames, numChannels}) => new SamplePeaks(
                    stages.map(({shift, numPeaks, dataOffset}) => new Peaks.Stage(shift, numPeaks, dataOffset)), data, numFrames, numChannels))
                const file: Option<PluginEditorContext.AudioFile> = Option.wrap(name).map(fileName => ({
                    name: fileName, info: Option.wrap(info),
                    peaks: decoded.map(each => ({
                        numFrames: each.numFrames, numChannels: each.numChannels,
                        paint: (context, channel, layout) => PeaksPainter.renderPixelStrips(context, each, channel, layout)
                    }))
                }))
                this.#audioFiles.set(key, {data: message, file})
                return true
            }
            case "audio-file-state": {
                const {key, state} = message
                if (!this.#audioObservers.has(key)) {return true}
                const states = this.#audioStates.get(key) ?? []
                if (state.type === "none" || state.type === "file") {states.splice(0, states.length, state)} else {states.splice(1, 1, state)}
                this.#audioStates.set(key, states)
                this.#audioObservers.get(key)?.forEach(observer => observer(state))
                return true
            }
            case "updated":
                this.#updates.notify()
                return true
            case "stream":
                this.#streams.get(message.id)?.procedure(message.values)
                return true
            case "clipboard":
                this.#clipboard.set(message.entryType, message.json)
                return true
            case "clipboard-data": {
                const read = this.#reads.get(message.id)
                this.#reads.delete(message.id)
                read?.(message.json)
                return true
            }
            case "bytes": {
                const resolvers = this.#bytes.get(message.id)
                this.#bytes.delete(message.id)
                resolvers?.resolve(Option.wrap(message.data))
                return true
            }
            default:
                return false
        }
    }

    terminate(): void {
        this.#terminator.terminate()
        this.#streams.forEach((_stream, id) => this.#send({type: "stream-close", id}))
        this.#streams.clear()
    }

    // menu entries the studio sent, `choose` tells it the index path of a chosen one
    static #entriesOf(list: ReadonlyArray<FrameProtocol.MenuData>, choose: Procedure<ReadonlyArray<int>>)
        : ReadonlyArray<PluginEditorContext.MenuEntry> {
        const entryOf = (data: FrameProtocol.MenuData, choice: ReadonlyArray<int>): PluginEditorContext.MenuEntry => {
            const {label, checked, selectable, separatorBefore, icon, children, action} = data
            return {
                label, checked, selectable, separatorBefore, icon,
                children: isDefined(children) ? () => children.map((child, index) => entryOf(child, [...choice, index])) : undefined,
                action: isDefined(action) ? () => choose(choice) : undefined
            }
        }
        return list.map((entry, index) => entryOf(entry, [index]))
    }

    static #fieldOf(pointer: PluginEditorContext.Pointer): PointerField {
        return pointer instanceof PointerField ? pointer : panic("The pointer is no field of this plugin")
    }

    #grooveOf(pointer: PluginEditorContext.Pointer): FrameProtocol.Groove {
        const field = FrameProject.#fieldOf(pointer)
        return this.#grooves.get(field.address.toString()) ?? panic(`${field.fieldName} points at no groove`)
    }

    #sidechainOf(pointer: PluginEditorContext.Pointer): FrameProtocol.Sidechain {
        const field = FrameProject.#fieldOf(pointer)
        return this.#sidechains.get(field.address.toString()) ?? panic(`${field.fieldName} is no sidechain pointer`)
    }

    #audioFileOf(pointer: PluginEditorContext.Pointer): Option<AudioFile> {
        const field = FrameProject.#fieldOf(pointer)
        if (field.pointerType !== Pointers.AudioFile) {return Option.None}
        return Option.wrap(this.#audioFiles.get(field.address.toString()))
    }

    // a cancelled picker rejects with an AbortError, as it does in the studio
    #files(ask: Procedure<int>): Promise<Extract<Answer, { type: "files-result" }>> {
        const {promise, resolve, reject} = Promise.withResolvers<Extract<Answer, { type: "files-result" }>>()
        this.#request("files-result", ask, answer => {
            if (answer.aborted) {return reject(Errors.AbortError)}
            if (isDefined(answer.error)) {return reject(new Error(answer.error))}
            resolve(answer)
        })
        return promise
    }

    // `answer` gets the studio's answer of type `type`, any other answer to the request is dropped
    #request<K extends Answer["type"]>(type: K, ask: Procedure<int>, answer: Procedure<Extract<Answer, { type: K }>>): void {
        const id = this.#state.ids++
        this.#requests.set(id, message => {if (FrameProject.#isAnswer(message, type)) {answer(message)}})
        ask(id)
    }

    static #isAnswer<K extends Answer["type"]>(message: Answer, type: K): message is Extract<Answer, { type: K }> {return message.type === type}

    #watch(type: string): void {
        if (this.#watched.has(type)) {return}
        this.#watched.add(type)
        this.#send({type: "clipboard-watch", entryType: type})
    }

    #read(type: string, menu: boolean, apply: Func<Optional<string>, boolean>): void {
        const id = this.#state.ids++
        this.#reads.set(id, json => this.#send({type: "clipboard-result", id, pasted: apply(json)}))
        this.#send({type: "clipboard-read", id, entryType: type, menu})
    }

    #decode<T>(json: Optional<string>, valid: Valid<T>): Option<T> {
        if (!isDefined(json)) {return Option.None}
        const {status, value} = tryCatch((): unknown => JSON.parse(json))
        return status === "success" && valid(value) ? Option.wrap(value) : Option.None
    }
}
