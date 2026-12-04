import {
    DefaultObservableValue, Exec, int, isDefined, Notifier, Option, Optional, panic, Procedure, Provider, Subscription, Terminable,
    Terminator, tryCatch
} from "@opendaw/lib-std"
import {Events, Shortcut, ShortcutManager} from "@opendaw/lib-dom"
import {EventCollection, Harmony, ppqn, ValueEvent} from "@opendaw/lib-dsp"
import {PointerField} from "@opendaw/lib-box"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {ClipboardPayload} from "@opendaw/plugin-ui"
import {FrameProtocol} from "./FrameProtocol"

type Valid<T> = PluginEditorContext.Valid<T>
type Stream = { readonly kind: FrameProtocol.StreamKind, readonly procedure: Procedure<Int32Array | Float32Array | number> }

// The studio's project as a frame sees it: the transport, the key and chord tracks and the unit mirrored from the studio,
// streams and clipboard reads answered by id, the plugin's shortcuts matched in the frame
export class FrameProject {
    readonly isPlaying: DefaultObservableValue<boolean>
    readonly position: DefaultObservableValue<ppqn>
    readonly bpm: DefaultObservableValue<number>

    readonly #send: Procedure<FrameProtocol.FrameMessage>
    readonly #terminator: Terminator
    readonly #updates: Notifier<void>
    readonly #keyNotifier: Notifier<void>
    readonly #chordNotifier: Notifier<void>
    readonly #tempoNotifier: Notifier<void>
    readonly #streams: Map<int, Stream>
    readonly #reads: Map<int, Procedure<Optional<string>>>
    readonly #bytes: Map<int, PromiseWithResolvers<Option<ArrayBufferLike>>>
    readonly #clipboard: Map<string, string>
    readonly #watched: Set<string>
    readonly #shortcuts: ReadonlyMap<string, Shortcut>
    readonly #grooves: Map<string, FrameProtocol.Groove>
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
        this.#tempoNotifier = new Notifier()
        this.#streams = new Map()
        this.#reads = new Map()
        this.#bytes = new Map()
        this.#clipboard = new Map()
        this.#watched = new Set()
        this.#grooves = new Map()
        this.#shortcuts = new Map(shortcuts.flatMap(({id, shortcut}): ReadonlyArray<readonly [string, Shortcut]> =>
            Shortcut.fromJSON(shortcut).mapOr(each => [[id, each]], [])))
        this.#state = {
            nextBar: undefined,
            keys: {enabled: false, key: Harmony.DefaultKey, events: []},
            chords: {enabled: false, events: []},
            unit: {noteNames: [], hasNotesTrack: false, selectedNotes: undefined},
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
                const shortcut = this.#shortcuts.get(id)
                if (!isDefined(shortcut)) {return Terminable.Empty}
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
            case "unit": {
                const {noteNames, hasNotesTrack, selectedNotes} = message
                this.#state.unit = {noteNames, hasNotesTrack, selectedNotes}
                return true
            }
            case "grooves":
                this.#grooves.clear()
                message.grooves.forEach(groove => this.#grooves.set(groove.key, groove))
                return true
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

    #grooveOf(pointer: PluginEditorContext.Pointer): FrameProtocol.Groove {
        const field = pointer instanceof PointerField ? pointer : panic("The pointer is no field of this plugin")
        return this.#grooves.get(field.address.toString()) ?? panic(`${field.fieldName} points at no groove`)
    }

    #watch(type: string): void {
        if (this.#watched.has(type)) {return}
        this.#watched.add(type)
        this.#send({type: "clipboard-watch", entryType: type})
    }

    #read(type: string, menu: boolean, apply: (json: Optional<string>) => boolean): void {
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
