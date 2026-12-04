import {
    int, isDefined, isRecord, Option, Optional, Procedure, Provider, RuntimeNotifier, Terminable, Terminator
} from "@opendaw/lib-std"
import {AnimationFrame, Clipboard, deferNextFrame} from "@opendaw/lib-dom"
import {Box, DeviceSchemaBox, Field, PointerField} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {PluginDeviceAdapter, PluginEditorContext} from "@opendaw/studio-adapters"
import {ClipboardEntry, ClipboardManager} from "@opendaw/studio-core"
import {FrameProtocol} from "@opendaw/plugin-frame"
import {StudioService} from "@/service/StudioService"
import {PatternSwitch} from "@/ui/devices/PatternSwitch"
import {PluginProjectQueries} from "@/ui/devices/PluginProjectQueries"
import {GrooveMenus} from "@/ui/grooves/GrooveMenus"

type Construct = {
    readonly service: StudioService
    readonly adapter: PluginDeviceAdapter
    readonly box: DeviceSchemaBox
    readonly send: Procedure<FrameProtocol.HostMessage>
    // the device box and the plugin's own boxes pointing into it
    readonly members: Provider<Iterable<Box>>
}

const isGroove = (pointer: PointerField): pointer is PointerField<Pointers.Groove> => pointer.pointerType === Pointers.Groove

// The project as the studio mirrors it into a frame: the transport, the key and chord tracks and the unit pushed when
// they change, streams and the clipboard served on the frame's requests
export class PluginFrameProject implements Terminable {
    static readonly #MAX_STREAMS = 256
    static readonly #MAX_WATCHED = 32
    static readonly #MAX_JSON = 1 << 20
    static readonly #MAX_NOTES = 1 << 16

    readonly #service: StudioService
    readonly #adapter: PluginDeviceAdapter
    readonly #box: DeviceSchemaBox
    readonly #send: Procedure<FrameProtocol.HostMessage>
    readonly #members: Provider<Iterable<Box>>
    readonly #terminator: Terminator
    readonly #streams: Map<int, Terminable>
    readonly #watched: Set<string>
    readonly #reads: Map<int, { readonly entry: Option<ClipboardEntry>, readonly menu: boolean }>
    readonly #last: { unit: string, grooves: string, clipboard: Optional<ClipboardEntry> }

    constructor({service, adapter, box, send, members}: Construct) {
        this.#service = service
        this.#adapter = adapter
        this.#box = box
        this.#send = send
        this.#members = members
        this.#terminator = new Terminator()
        this.#streams = new Map()
        this.#watched = new Set()
        this.#reads = new Map()
        this.#last = {unit: "", grooves: "", clipboard: undefined}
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
            send({type: "updated"})
        })
        transport()
        keys()
        chords()
        tempo()
        this.#sendUnit()
        this.#sendGrooves()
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
            AnimationFrame.add(() => this.#relayClipboard()),
            Terminable.create(() => {
                this.#streams.forEach(stream => stream.terminate())
                this.#streams.clear()
            }))
    }

    // answers the frame's project requests, false for any other message
    receive(message: FrameProtocol.FrameMessage): boolean {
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
            case "export-notes":
                this.#exportNotes(message)
                return true
            case "clipboard-watch":
                if (typeof message.entryType === "string" && this.#watched.size < PluginFrameProject.#MAX_WATCHED) {
                    this.#watched.add(message.entryType)
                    this.#last.clipboard = undefined
                }
                return true
            case "clipboard-write": {
                if (typeof message.entryType !== "string" || typeof message.json !== "string"
                    || message.json.length > PluginFrameProject.#MAX_JSON) {return true}
                ClipboardManager.write({type: message.entryType, data: new TextEncoder().encode(message.json).buffer, count: 1})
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
                if (typeof message.entryType === "string" && message.data instanceof ArrayBuffer) {
                    Clipboard.writeText(ClipboardManager.encode({type: message.entryType, data: message.data, count: 1}))
                }
                return true
            case "bytes-read": {
                const {id, entryType} = message
                Option.async(Clipboard.readText()).then(text => this.#send({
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

    #sendUnit(): void {
        const unit = this.#adapter.audioUnitBoxAdapter()
        const message: FrameProtocol.Unit = {
            type: "unit",
            noteNames: Array.from({length: 128}, (_, note) => PluginProjectQueries.noteName(unit, note).unwrapOrUndefined()),
            hasNotesTrack: PluginProjectQueries.hasNotesTrack(unit),
            selectedNotes: PluginProjectQueries.selectedNotes(this.#service.project).unwrapOrUndefined()
        }
        const json = JSON.stringify(message)
        if (json === this.#last.unit) {return}
        this.#last.unit = json
        this.#send(message)
    }

    #groovePointers(): ReadonlyArray<PointerField<Pointers.Groove>> {
        const found: Array<PointerField<Pointers.Groove>> = []
        const visit = (field: Field): void => {
            if (field instanceof PointerField && isGroove(field)) {found.push(field)}
            field.fields().forEach(visit)
        }
        Array.from(this.#members()).forEach(member => member.fields().forEach(visit))
        return found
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
    #readClipboard({id, entryType, menu}: Extract<FrameProtocol.FrameMessage, { type: "clipboard-read" }>): void {
        Option.async(Clipboard.readText()).then(text => {
            const system = text.flatMap(ClipboardManager.decode)
            const entry = (system.nonEmpty() ? system : ClipboardManager.peek())
                .flatMap(each => each.type === entryType ? Option.wrap(each) : Option.None)
            this.#reads.set(id, {entry, menu: menu === true})
            this.#send({type: "clipboard-data", id, json: entry.map(({data}) => new TextDecoder().decode(data)).unwrapOrUndefined()})
        })
    }

    // the studio's clipboard entry, when it is of a watched type, so pastable answers at once
    #relayClipboard(): void {
        const entry = ClipboardManager.peek()
        if (entry.unwrapOrUndefined() === this.#last.clipboard) {return}
        this.#last.clipboard = entry.unwrapOrUndefined()
        entry.ifSome(({type, data}) => {
            if (this.#watched.has(type)) {this.#send({type: "clipboard", entryType: type, json: new TextDecoder().decode(data)})}
        })
    }
}
