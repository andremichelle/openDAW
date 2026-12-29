import type {
    Exec,
    Func,
    int,
    JSONValue,
    Lifecycle,
    MutableObservableValue,
    ObservableValue,
    Observer,
    Option,
    Optional,
    Procedure,
    Provider,
    StringMapping,
    StringResult,
    Subscription,
    Terminable,
    unitValue,
    ValueGuide,
    ValueMapping
} from "@opendaw/lib-std"
import type {AudioData, Harmony, ppqn} from "@opendaw/lib-dsp"
import type {Colors} from "@opendaw/studio-enums"
import type {Sample} from "../sample/Sample"
import type {SoundfontBank} from "../soundfont/SoundfontBank"

/** an editor is `export default (context: PluginEditorContext) => HTMLElement`, the host draws the device around it */
export interface PluginEditorContext {
    /** ends with the editor, what it owns ends with it */
    readonly lifecycle: Lifecycle
    /** the device box */
    readonly box: PluginEditorContext.Box
    /** the device's automatable fields */
    readonly parameters: PluginEditorContext.Parameters
    /** the plain fields of the device and of the plugin's own boxes */
    readonly fields: PluginEditorContext.Fields
    /** the host's controls, menus, dialogs and drop targets */
    readonly ui: PluginEditorContext.UI
    /** the studio's colours and fonts */
    readonly theme: PluginEditorContext.Theme
    /** what the editor reads from the project around the device */
    readonly project: PluginEditorContext.Project
    /** the plugin's own boxes in collection fields */
    readonly boxes: PluginEditorContext.Boxes
    /** the presets the plugin brings along (plugin.json) */
    readonly presets: PluginEditorContext.Presets
    /** the studio's clipboard */
    readonly clipboard: PluginEditorContext.Clipboard
    /** the plugin's keyboard shortcuts */
    readonly shortcuts: PluginEditorContext.Shortcuts
    /** dialogs, files, samples and soundfonts */
    readonly services: PluginEditorContext.Services
    /** a development build of the studio (localhost, dev.opendaw.studio), for tools meant for the plugin's developers */
    readonly development: boolean
    /** changes the project as one undo step; `mark` false joins the change to the previous step (a drag in progress) */
    edit(procedure: Exec, mark?: boolean): void
    /** ends an undo step, the next edit starts a new one */
    mark(): void
    /** drops the edits since the last mark (a cancelled drag) */
    revert(): void
    /** undoes the last step of the project, as the studio's own Undo, call it from a click */
    undo(): void
    /** one of the plugin's editorWorkers (plugin.json) in a worker of its own, ended with the editor or by terminate */
    wasmWorker(file: string): PluginEditorContext.WasmWorker
    /** a context whose controls end when the scope does (a section shown while its tab is selected) */
    scope(): PluginEditorContext.Scope
}

export namespace PluginEditorContext {
    /** the name of one of the studio's colours, see [Colour names](/guide/18-formats/#colour-names) */
    export type ColorName = keyof typeof Colors

    /** the studio's services a plugin's editor and its import module share */
    export interface Services {
        /** a dialog choosing one of `choices`, none when cancelled */
        select<T>(spec: {
            readonly headline: string, readonly message: string,
            readonly choices: ReadonlyArray<{ readonly text: string, readonly value: T }>, readonly okText?: string
        }): Promise<Option<T>>
        /** the studio's reader of soundfont files, none when it cannot be loaded, throws on what it cannot read */
        soundfontReader(): Promise<Option<Func<ArrayBuffer, SoundfontBank.Bank>>>
        /** none when the reader cannot be loaded, rejects when the bytes are no soundfont it can read */
        readSoundfont(buffer: ArrayBuffer): Promise<Option<SoundfontBank.Bank>>
        /** files chosen in the studio's file picker (also in a frame), rejects with an AbortError when cancelled */
        openFiles(options: { readonly types?: ReadonlyArray<FileType>, readonly multiple?: boolean }): Promise<ReadonlyArray<File>>
        /** saved to a file chosen in the studio's file picker, resolves with its name, rejects with an AbortError when cancelled */
        saveFile(buffer: ArrayBuffer, options: { readonly suggestedName?: string, readonly types?: ReadonlyArray<FileType> }): Promise<string>
        /** an audio file stored in the sample library without tempo detection, the project keeps it as made by its user */
        importSample(name: string, buffer: ArrayBuffer): Promise<Sample>
        /** samples of the library filed under a folder path */
        fileSamples(folder: ReadonlyArray<string>, samples: ReadonlyArray<Sample>): Promise<void>
        /** audio files stored as samples with progress, the ones that cannot be read reported and left out */
        importFiles(files: ReadonlyArray<File>): Promise<ReadonlyArray<Sample>>
    }
    /** a type of a file picker: {description: "Soundfont", accept: {"application/octet-stream": [".sf2"]}} */
    export interface FileType {
        /** the name of the file type in the picker */
        readonly description: string
        /** file extensions by MIME type */
        readonly accept: Readonly<Record<`${string}/${string}`, ReadonlyArray<`.${string}`>>>
    }
    /** a part of an editor with its own lifetime, ended with terminate */
    export interface Scope extends Terminable {
        /** the context whose controls end with the scope */
        readonly context: PluginEditorContext
    }
    /** runs an export of a standalone wasm module with `input`, resolves with the bytes it wrote */
    export interface WasmWorker extends Terminable {
        /** calls the export `method` with `input`, rejects when the module returns a negative result or more than `maxResultBytes` */
        call(method: string, input: ArrayBuffer,
             options: { readonly maxResultBytes: int, readonly signal?: AbortSignal }): Promise<ArrayBuffer>
    }

    /** the automatable fields by their path of schema names ("highPass.frequency" in a nested object) */
    export interface Parameters {
        /** a number parameter by its path */
        number(name: string): Parameter<number>
        /** a boolean parameter by its path */
        boolean(name: string): Parameter<boolean>
        /** the schema key of a parameter, for an order that follows the schema */
        key(name: string): int
    }

    /** an automatable parameter of the device (the studio's AutomatableParameterFieldAdapter in its own page) */
    export interface Parameter<T extends number | boolean> {
        /** the name shown in the studio */
        readonly name: string
        /** where a knob's arc starts, 0 for a unipolar and 0.5 for a bipolar parameter */
        readonly anchor: unitValue
        /** maps between the value and its unit value (0 to 1) */
        readonly valueMapping: ValueMapping<T>
        /** prints and parses the value as text */
        readonly stringMapping: StringMapping<T>
        /** the stored value, without automation and modulation */
        getValue(): T
        /** writes the value, inside `edit` */
        setValue(value: T): void
        /** takes effect at `position` (the next bar), at once without one */
        setValueAt(value: T, position: Option<ppqn>): void
        /** the stored value mapped to 0 to 1 */
        getUnitValue(): unitValue
        /** writes the value from 0 to 1, inside `edit` */
        setUnitValue(value: unitValue): void
        /** the value with automation and modulation applied */
        getControlledValue(): T
        /** the value with automation and modulation applied, mapped to 0 to 1 */
        getControlledUnitValue(): unitValue
        /** the value as text and its unit */
        getPrintValue(): Readonly<StringResult>
        /** writes the value parsed from text, inside `edit` */
        setPrintValue(text: string): void
        /** notified when the stored value changes */
        subscribe(observer: Observer<Parameter<T>>): Subscription
        /** called at once, then on every change */
        catchupAndSubscribe(observer: Observer<Parameter<T>>): Subscription
    }

    /** a field of one of the plugin's boxes, a collection its boxes point into */
    export interface Field {
        /** the field's name in the schema */
        readonly fieldName: string
    }

    /** a plain value field, written inside `edit` */
    export interface Value<T extends number | boolean | string> extends Field, MutableObservableValue<T> {}

    /** a pointer field, its target read with `boxes.targetOf` and written with `boxes.refer` */
    export interface Pointer extends Field {
        /** refers the pointer to nothing */
        defer(): void
        /** notified when the pointer refers to something else */
        subscribe(observer: Observer<Pointer>): Subscription
        /** called at once, then on every change */
        catchupAndSubscribe(observer: Observer<Pointer>): Subscription
    }

    /** the device box or one of the plugin's own boxes, its uuid read with `boxes.uuidOf` */
    export interface Box {
        /** the box type */
        readonly name: string
        /** a field by its schema name, none when the box has none of that name */
        field(name: string): Option<Field>
        /** false once deleted (or undone) */
        isAttached(): boolean
        /** deletes it without renumbering the others of its collection (`boxes.remove` renumbers) */
        delete(): void
    }

    /** the plain fields by their schema field name, of the device or of one of the plugin's own boxes, written through `edit` */
    export interface Fields {
        /** a number field by its name */
        number(name: string, owner?: Box): Value<number>
        /** a boolean field by its name */
        boolean(name: string, owner?: Box): Value<boolean>
        /** a string field by its name */
        string(name: string, owner?: Box): Value<string>
        /** a pointer by a path of names and array indices ("patterns.3.groove") */
        pointer(path: string, owner?: Box): Pointer
    }

    /** shown by its label, by one of the studio's icons when `icon` names one, or by the plugin's own `element` */
    export interface Choice {
        /** the value it sets */
        readonly value: number | boolean
        /** its text */
        readonly label: string
        /** shown when the pointer rests on it */
        readonly tooltip?: string
        /** one of the studio's icons by name, shown instead of the label */
        readonly icon?: string
        /** the plugin's own element, shown instead of the label */
        readonly element?: HTMLElement
    }

    /** a canvas in device pixels, drawn again on `update` */
    export interface Canvas {
        /** the 2d context, in device pixels */
        readonly context: CanvasRenderingContext2D
        /** device pixels per CSS pixel */
        readonly devicePixelRatio: number
        /** in device pixels */
        readonly width: number
        /** in device pixels */
        readonly height: number
    }

    /** a canvas that draws itself again on update */
    export interface Display {
        /** the canvas element to place in the editor */
        readonly element: HTMLCanvasElement
        /** draws the canvas again, at the next frame */
        readonly update: Exec
    }

    /** a menu entry, `children` makes it a submenu, `shortcut` names one of the plugin's shortcuts (plugin.json) */
    export interface MenuEntry {
        /** its text */
        readonly label: string
        /** shows a check mark */
        readonly checked?: boolean
        /** false shows it disabled */
        readonly selectable?: boolean
        /** a line above it */
        readonly separatorBefore?: boolean
        /** the id of one of the plugin's shortcuts (plugin.json), shown beside the label */
        readonly shortcut?: string
        /** one of the studio's icons before the label */
        readonly icon?: string
        /** the entries of its submenu */
        readonly children?: Provider<ReadonlyArray<MenuEntry>>
        /** runs when it is chosen */
        readonly action?: Exec
        /** drawn as a header row: one of the studio's icons and a colour */
        readonly header?: { readonly icon: string, readonly color: ColorName }
    }

    /** a plain number edited by dragging and typing: shown by `print` as value and unit */
    export interface ValueLabel {
        /** the lowest value */
        readonly min: number
        /** the highest value */
        readonly max: number
        /** the step of dragging and of the arrow keys */
        readonly step: number
        /** the value and its unit as text */
        readonly print: Func<number, readonly [value: string, unit: string]>
        /** the value of typed text, undefined when it is none */
        readonly parse?: Func<string, Optional<number>>
        /** reads the value */
        readonly get: Provider<number>
        /** writes the value, the host wraps it in an edit */
        readonly set: Procedure<number>
        /** false shows the label disabled */
        readonly available?: Provider<boolean>
    }

    /** one of `names`, chosen from a menu */
    export interface ChoiceLabel {
        /** the names of the choices */
        readonly names: ReadonlyArray<string>
        /** the index of the current choice */
        readonly get: Provider<int>
        /** writes the index of a choice, the host wraps it in an edit */
        readonly set: Procedure<int>
        /** false shows the label disabled */
        readonly available?: Provider<boolean>
    }

    /** the sample an audio file pointer refers to */
    export interface AudioFile {
        /** the sample's name */
        readonly name: string
        /** its frame count and sample rate, once loaded */
        readonly info: Option<{ readonly numFrames: int, readonly sampleRate: number }>
        /** its peaks, once loaded */
        readonly peaks: Option<Peaks>
    }

    /** the state of an audio file pointer: none, a file, loading, loaded or failed */
    export type AudioFileState =
        | { readonly type: "none" }
        | { readonly type: "file", readonly name: string }
        | { readonly type: "progress", readonly progress: unitValue }
        | { readonly type: "loaded", readonly name: string }
        | { readonly type: "error", readonly reason: string }

    /** a sample's peaks: `paint` draws a channel's frames u0 to u1 into x0 to x1 and y0 to y1, v0 to v1 the level range */
    export interface Peaks {
        /** the frames of the sample */
        readonly numFrames: int
        /** the channels of the sample */
        readonly numChannels: int
        /** draws a channel into a canvas */
        paint(context: CanvasRenderingContext2D, channel: int, layout: PeaksLayout): void
    }

    /** the section of a sample and where it is drawn */
    export type PeaksLayout = {
        /** the first frame */
        u0: number
        /** the last frame */
        u1: number
        /** the left edge in pixels */
        x0: number
        /** the right edge in pixels */
        x1: number
        /** the level at the bottom */
        v0: number
        /** the level at the top */
        v1: number
        /** the top edge in pixels */
        y0: number
        /** the bottom edge in pixels */
        y1: number
    }

    /** the host's behaviour on the plugin's elements, its overlays and its data, the house controls are @opendaw/plugin-ui */
    export interface UI {
        /** the studio's soundfont of a soundfont file pointer and the preset at `presetIndex`: library, import, presets */
        soundfont(file: Pointer, presetIndex: Value<number>): HTMLElement
        /** the studio's Neural Amp Modeler model of a model pointer: browse TONE3000 or the hard drive, step through a pack */
        neuralAmpModel(pointer: Pointer): HTMLElement
        /** the studio's buttons to the previous and the next of the plugin's presets, with the name of the current one */
        presetSteps(): HTMLElement
        /** opens a menu of `entries` below `anchor` (a table cell choosing a value) */
        openMenu(anchor: HTMLElement, entries: ReadonlyArray<MenuEntry>): void
        /** the sources a sidechain pointer can listen to as menu entries, choosing one refers it and runs `select` in one edit */
        sidechainEntries(pointer: Pointer, select?: Exec): ReadonlyArray<MenuEntry>
        /** the house drop zone of an audio file pointer: drop or choose a sample, `entries` added to its menu */
        sampleDropZone(pointer: Pointer, entries?: Provider<ReadonlyArray<MenuEntry>>): HTMLElement
        /** a folder of the openDAW sample library (`path` of folder names) loading into an audio file pointer, stock plugins only */
        libraryMenu(pointer: Pointer, path: ReadonlyArray<string>, options?: { readonly separatorBefore?: boolean }): MenuEntry
        /** the studio's sample drop on `drop`, its sample browser on a click on `browse`, its sample menu on `menu`, its recorder on a click on `record` */
        sampleTarget(pointer: Pointer, elements: {
            readonly drop: HTMLElement, readonly browse?: HTMLElement, readonly menu?: HTMLElement, readonly record?: HTMLElement
        }): void
        /** entries the host shows in the device's menu, first unless `last` */
        deviceMenu(entries: Provider<ReadonlyArray<MenuEntry>>, options?: { readonly last?: boolean }): void
        /** a number by dragging, the wheel and typing, a boolean by a click, with the value flyout and the automation menu */
        parameter(element: HTMLElement, parameter: Parameter<number> | Parameter<boolean>, options?: {
            /** false leaves the value to the plugin, only the menu stays */
            readonly change?: boolean
            readonly flyout?: boolean
            /** false leaves out the automation and MIDI learn menu */
            readonly automation?: boolean
            readonly guide?: ValueGuide.Options
            /** the automation frame drawn that many px outside the element */
            readonly offset?: number
        }): HTMLElement
        /** a click on the plugin's element sets `value` in one edit */
        choice<T extends number | boolean>(element: HTMLElement, target: Parameter<T> | Value<T>, value: T): Subscription
        /** a press on the plugin's element opens the menu of `entries` below it, another press closes it */
        menu(element: HTMLElement, entries: Provider<ReadonlyArray<MenuEntry>>): Subscription
        /** the studio's floating text input, resolves with the typed text, rejects when cancelled */
        floatingInput(anchor: HTMLElement, value: string, options?: {
            readonly unit?: string, readonly numeric?: boolean, readonly at?: { readonly clientX: number, readonly clientY: number }
        }): Promise<string>
        /** Create Automation, or Remove Automation when it has a track, for the plugin's own menus */
        automationEntries(parameter: Parameter<number> | Parameter<boolean>): ReadonlyArray<MenuEntry>
        /** `exclusive` keeps the menus of the elements around it closed */
        contextMenu(element: HTMLElement, entries: Func<{ readonly clientX: number, readonly clientY: number }, ReadonlyArray<MenuEntry>>,
                    exclusive?: boolean): Subscription
        /** shows `text` when the pointer rests on `element` */
        tooltip(element: HTMLElement, text: Provider<string>): Subscription
        /** the studio's editor of the groove a pointer refers to (choosing it and its settings), drawn again when it changes */
        grooveEditor(pointer: Pointer): HTMLElement
        /** samples, audio files and soundfonts dropped on `target`, `locate` returns what takes the samples when they are ready */
        sampleDrop(target: HTMLElement, highlight: HTMLElement, locate: Func<DragEvent, Procedure<ReadonlyArray<Sample>>>): Subscription
        /** the studio's recorder, the saved recording or none when cancelled, call it from a click */
        recordSample(): Promise<Option<Sample>>
        /** the plugin's window of this device, closed with the device or the project, `content` builds it with a context of its own */
        window(spec: { readonly title: string, readonly icon: string, readonly width: int, readonly height: int },
               content: Func<PluginEditorContext, HTMLElement>): void
        /** an element in the device's header, beside its name */
        header(element: HTMLElement): void
        /** dragging `element` drags the sample `pointer` refers to, as the sample browser does (onto a track, a sampler) */
        sampleSource(element: HTMLElement, pointer: Provider<Optional<Pointer>>): Subscription
        /** the studio's notification, `origin` places it at an element */
        notify(message: string, icon?: string, origin?: Element): void
        /** a modal dialog: `content` builds its body with a context of its own, ended when the dialog closes */
        dialog(spec: Dialog, content: Func<PluginEditorContext, HTMLElement>): void
        /** a modal dialog of a view the editor module exports, what the view sends arrives at `receive` */
        dialog(spec: DialogHead, view: DialogView, input: JSONValue, receive: Procedure<JSONValue>): void
        /** whether `target` is one of the device's parameters or a plain field, not a model of the plugin's own */
        isParameter(target: unknown): target is Parameter<number> | Parameter<boolean>
        /** whether `target` is a plain field */
        isValue(target: unknown): target is Value<number> | Value<boolean> | Value<string>
        /** the menu choosing the groove `pointer` refers to: go to it, none, every groove, new */
        grooveEntries(pointer: Pointer): ReadonlyArray<MenuEntry>
        /** the name of the groove `pointer` refers to, "None" when it refers to none */
        grooveName(pointer: Pointer): string
    }

    /** the head of a dialog */
    export interface DialogHead {
        /** the title */
        readonly headline: string
        /** one of the studio's icons by name */
        readonly icon: string
        /** the dialog grows with its content */
        readonly growWidth?: boolean
    }
    /** a button closes the dialog with `close` */
    export interface DialogButton {
        /** its label */
        readonly text: string
        /** the highlighted button */
        readonly primary?: boolean
        /** runs on a click, `close` closes the dialog */
        readonly action: Procedure<Exec>
    }
    /** a dialog with its buttons */
    export interface Dialog extends DialogHead {
        /** the buttons at the bottom */
        readonly buttons: ReadonlyArray<DialogButton>
    }
    /** the body of a dialog view and its buttons */
    export interface DialogBody {
        /** the content */
        readonly element: HTMLElement
        /** the buttons at the bottom */
        readonly buttons: ReadonlyArray<DialogButton>
    }
    /** builds a dialog's body from the opener's `input`, `send` hands values back to the opener */
    export type DialogView = (context: PluginEditorContext, input: JSONValue, send: Procedure<JSONValue>) => DialogBody
    /** the notes of a region or clip, positions from its start */
    export interface Notes {
        /** a region of the timeline or a clip */
        readonly kind: "region" | "clip"
        /** the length in ppqn */
        readonly duration: ppqn
        /** the notes, positions from its start */
        readonly notes: ReadonlyArray<Note>
    }
    /** a note written by notes.export, positions and durations in ppqn */
    export interface Note {
        /** from the start of the region or clip */
        readonly position: ppqn
        /** its length */
        readonly duration: ppqn
        /** the MIDI key, 60 is C3 in openDAW */
        readonly pitch: int
        /** 0 to 1 */
        readonly velocity: unitValue
    }

    /** what the editor reads from around its device */
    export interface Project {
        /** whether the transport plays */
        readonly isPlaying: ObservableValue<boolean>
        /** the name of the output a sidechain pointer listens to, none when it listens to nothing */
        sidechainLabel(pointer: Pointer): Option<string>
        /** the key of the project's key track at `position`, and its changes */
        keyAt(position: ppqn): Harmony.Key
        /** notified when the key track changes */
        subscribeToKeys(observer: Exec): Subscription
        /** the chord of the project's chord track at `position`, and its changes */
        chordAt(position: ppqn): Option<Harmony.Chord>
        /** notified when the chord track changes */
        subscribeToChords(observer: Exec): Subscription
        /** the name of the groove a pointer refers to, "None" without one */
        grooveName(pointer: Pointer): string
        /** a transient value the device reads at `key`, not stored (a string plucked while it is tuned) */
        override(key: int, value: number | boolean): void
        /** the seconds of the audio file a pointer refers to, none without one */
        audioFileSeconds(pointer: Pointer): Option<number>
        /** the sample a pointer refers to: its name, once loaded its frames and its peaks */
        audioFile(pointer: Pointer): Option<AudioFile>
        /** notified when the pointer changes and while its sample loads */
        subscribeAudioFile(pointer: Pointer, observer: Procedure<AudioFileState>): Subscription
        /** the sample rate the studio's audio runs at */
        readonly sampleRate: number
        /** the playhead in ppqn */
        readonly position: ObservableValue<ppqn>
        /** where a pattern change takes effect: the next bar while playing, none when stopped */
        nextBar(): Option<ppqn>
        /** the integers or floats the device broadcasts on its address extended by `key`, on its own address without one */
        integers(key: Optional<int>, procedure: Procedure<Int32Array>): Subscription
        /** the floats the device broadcasts on its address extended by `key`, on its own address without one */
        floats(key: Optional<int>, procedure: Procedure<Float32Array>): Subscription
        /** a single float the device broadcasts (a phase), not an array */
        float(key: Optional<int>, procedure: Procedure<number>): Subscription
        /** plays a note on the device's unit until the returned terminable ends it, or for `duration` when given */
        audition(pitch: int, velocity: unitValue, duration?: ppqn): Terminable
        /** the unit, without its effects, as a local instrument preset of this plugin */
        savePreset(spec: { readonly uuid: string, readonly name: string, readonly description: string }): Promise<void>
        /** the key of the Playfield pad the device plays on, none outside a pad */
        padKey(): Option<int>
        /** the tempo in bpm at a position, and a notification when the tempo map changes */
        tempoAt(position: ppqn): number
        /** notified when the tempo map changes */
        subscribeToTempo(observer: Exec): Subscription
        /** the name the unit's input gives a note (a Playfield pad), none for a plain instrument */
        noteName(note: int): Option<string>
        /** any edit of the project, once per frame */
        subscribeToUpdates(observer: Exec): Subscription
        /** the notes the unit plays now (its input and the playing regions), and their changes */
        isNoteOn(key: int): boolean
        /** notified when a note starts or stops */
        subscribeToNotes(observer: Exec): Subscription
        /** the project's tempo in bpm */
        readonly bpm: ObservableValue<number>
        /** plays the sample an audio file pointer refers to in the sample preview, stops it when it plays */
        previewSample(pointer: Pointer): void
        /** stops the sample preview */
        stopPreview(): void
        /** inside an edit: the uuid of the project's audio file of a library sample, made when the project has none */
        useSample(sample: Sample): string
        /** the frames of the sample an audio file pointer refers to, none without one or when it cannot be loaded */
        sampleFrames(pointer: Pointer): Promise<Option<AudioData>>
        /** a note region at the playhead (or a clip in the first free slot) in one edit, false without a notes track */
        exportNotes(name: string, duration: ppqn, notes: ReadonlyArray<Note>, target?: "region" | "clip"): boolean
        /** the notes of the first selected note region or clip, none without one */
        selectedNotes(): Option<Notes>
    }

    /** a preset of the plugin's preset file */
    export interface PresetEntry {
        /** its name */
        readonly name: string
        /** its group in the preset menu */
        readonly group?: string
        /** who made it */
        readonly author?: string
    }

    /** the preset the device has */
    export interface Preset extends PresetEntry {
        /** its place in `list` */
        readonly index: int
        /** whether a value was changed since it was chosen */
        readonly changed: boolean
    }

    /** the presets the plugin brings along, for buttons of the plugin's own; `ui.presetSteps` is the finished control */
    export interface Presets {
        /** all of them in the order of the preset menu, group after group, empty without a preset file */
        list(): ReadonlyArray<PresetEntry>
        /** the preset the device has, none before one was chosen */
        current(): Option<Preset>
        /** takes the next (1) or the previous (-1) in the order of the preset menu as one undo step, round at the ends */
        step(direction: -1 | 1): void
        /** takes the preset at `index` of the list as one undo step */
        choose(index: int): void
        /** sets everything a preset sets to its default as one undo step, no preset is the current one then */
        reset(): void
        /** takes only the fields at `paths` from the preset at `index`, of several presets in one undo step */
        mix(parts: ReadonlyArray<{ readonly index: int, readonly paths: ReadonlyArray<string> }>): void
        /** the current preset now and whenever it changes */
        catchupAndSubscribe(observer: Procedure<Option<Preset>>): Subscription
    }

    /** the plugin's own boxes in a collection field, as the script context has them */
    export interface Boxes {
        /** the plugin's boxes pointing into `field`, in their index order */
        collect(field: Field): ReadonlyArray<Box>
        /** a new box of one of the plugin's types, pointing into `field` after the others, inside `edit` */
        append(name: string, field: Field, procedure?: Procedure<Box>): Box
        /** moves a collected box to `index`, the others renumbered, inside `edit` */
        move(box: Box, index: int): void
        /** deletes a collected box, the others close the gap, inside `edit` */
        remove(box: Box): void
        /** the uuid of a box as text */
        uuidOf(box: Box): string
        /** the uuid of the box a pointer refers to (or of the box of the field it refers to), none if it refers to nothing */
        targetOf(pointer: Pointer): Optional<string>
        /** the field of one of the plugin's boxes a pointer refers to (a group's zones), none otherwise */
        targetField(pointer: Pointer): Optional<Field>
        /** refers `pointer` to the box with `uuid` or to a field of the plugin's boxes, defers it when it may not point there */
        refer(pointer: Pointer, target: Optional<string> | Field): void
        /** inside an edit: the project's audio file with `uuid` goes when nothing uses it any more */
        releaseSample(uuid: string): void
    }

    /** tells clipboard data of the expected shape */
    export type Valid<T> = (value: unknown) => value is T

    /** the studio's clipboard, entries of the plugin's own types carry JSON */
    export interface Clipboard {
        /** puts an entry of the plugin's own `type` on the clipboard */
        write(type: string, data: unknown): void
        /** Cmd+C and Cmd+V while `element` holds the focus */
        install<T>(element: HTMLElement, type: string, valid: Valid<T>, handler: {
            readonly canCopy: Provider<boolean>
            /** whether a paste has a target, by default always */
            readonly canPaste?: Provider<boolean>
            readonly copy: Provider<Option<T>>
            readonly paste: Procedure<T>
        }): Subscription
        /** whether the clipboard holds an entry of `type` for a menu's paste entry, and that paste */
        pastable<T>(type: string, valid: Valid<T>): boolean
        /** applies the clipboard's entry of `type` when it has the shape `valid` tests */
        paste<T>(type: string, valid: Valid<T>, apply: Procedure<T>): void
        /** whether `value` has the shape of `template`: the same keys and list lengths, the same type at every leaf */
        matches(template: unknown, value: unknown): boolean
        /** an entry of the plugin's own binary format on the system clipboard, and reading it back */
        writeBytes(type: string, data: ArrayBufferLike): Promise<void>
        /** the system clipboard's entry of the plugin's binary `type`, none without one */
        readBytes(type: string): Promise<Option<ArrayBufferLike>>
    }

    /** the plugin's shortcuts, declared in plugin.json so they are listed and can be rebound */
    export interface Shortcuts {
        /** runs `action` when the shortcut `id` (plugin.json) is pressed while `element` holds the focus, true when handled */
        on(element: HTMLElement, id: string, action: Provider<boolean>): Subscription
    }

    /** the studio's colours and fonts for a plugin's own drawing */
    export interface Theme {
        /** `brightness` shifts the lightness in percent points */
        color(name: ColorName, opacity?: number, brightness?: number): string
        /** the display's stroke colour */
        display(opacity?: number): string
        /** the display's fill colour, for dots and marks */
        displayFill(): string
        /** the display's grid colour */
        grid(opacity?: number): string
        /** the house font for a canvas at `size` pixels, `weight` a CSS weight or true for bold */
        font(size: number, weight?: number | boolean): string
    }
}
