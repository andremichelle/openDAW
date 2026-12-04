import type {
    Exec,
    Func,
    int,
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

// The plugin framework: everything a plugin's editor gets from the host to draw its controls area. The host draws the
// device around it (header, menu, meter). An editor is `export default (context: PluginEditorContext) => HTMLElement`
// (plans/opendaw-plugin-fold.md, section 3).
export interface PluginEditorContext {
    readonly lifecycle: Lifecycle
    readonly box: PluginEditorContext.Box
    readonly parameters: PluginEditorContext.Parameters
    readonly fields: PluginEditorContext.Fields
    readonly ui: PluginEditorContext.UI
    readonly theme: PluginEditorContext.Theme
    readonly project: PluginEditorContext.Project
    readonly boxes: PluginEditorContext.Boxes
    readonly clipboard: PluginEditorContext.Clipboard
    readonly shortcuts: PluginEditorContext.Shortcuts
    readonly services: PluginEditorContext.Services
    // changes the project as one undo step; `mark` false joins the change to the previous step (a drag in progress)
    edit(procedure: Exec, mark?: boolean): void
    // ends an undo step, the next edit starts a new one
    mark(): void
    // drops the edits since the last mark (a cancelled drag)
    revert(): void
    // one of the plugin's editorWorkers (plugin.json) in a worker of its own, ended with the editor or by terminate
    wasmWorker(file: string): PluginEditorContext.WasmWorker
    // a context whose controls end when the scope does (a section shown while its tab is selected)
    scope(): PluginEditorContext.Scope
}

export namespace PluginEditorContext {
    // the studio's services a plugin's editor and its import module share
    export interface Services {
        // a dialog choosing one of `choices`, none when cancelled
        select<T>(spec: {
            readonly headline: string, readonly message: string,
            readonly choices: ReadonlyArray<{ readonly text: string, readonly value: T }>, readonly okText?: string
        }): Promise<Option<T>>
        // the studio's reader of soundfont files (.sf2, .sf3, .dls), none when it cannot be loaded, it throws on what it
        // cannot read
        soundfontReader(): Promise<Option<Func<ArrayBuffer, SoundfontBank.Bank>>>
        // an audio file stored in the sample library without tempo detection, the project keeps it as made by its user
        importSample(name: string, buffer: ArrayBuffer): Promise<Sample>
        // samples of the library filed under a folder path
        fileSamples(folder: ReadonlyArray<string>, samples: ReadonlyArray<Sample>): Promise<void>
        // audio files stored as samples with progress, the ones that cannot be read reported and left out
        importFiles(files: ReadonlyArray<File>): Promise<ReadonlyArray<Sample>>
    }
    export interface Scope extends Terminable {
        readonly context: PluginEditorContext
    }
    // runs an export of a standalone wasm module with `input`, resolves with the bytes it wrote
    export interface WasmWorker extends Terminable {
        call(method: string, input: ArrayBuffer,
             options: { readonly maxResultBytes: int, readonly signal?: AbortSignal }): Promise<ArrayBuffer>
    }

    // the automatable fields by their path of schema names ("highPass.frequency" in a nested object)
    export interface Parameters {
        number(name: string): Parameter<number>
        boolean(name: string): Parameter<boolean>
        // the schema key of a parameter, for an order that follows the schema
        key(name: string): int
    }

    // an automatable parameter of the device (the studio's AutomatableParameterFieldAdapter in its own page)
    export interface Parameter<T extends number | boolean> {
        readonly name: string
        readonly anchor: unitValue
        readonly valueMapping: ValueMapping<T>
        readonly stringMapping: StringMapping<T>
        getValue(): T
        setValue(value: T): void
        // takes effect at `position` (the next bar), at once without one
        setValueAt(value: T, position: Option<ppqn>): void
        getUnitValue(): unitValue
        setUnitValue(value: unitValue): void
        // the value with automation and modulation applied
        getControlledValue(): T
        getControlledUnitValue(): unitValue
        getPrintValue(): Readonly<StringResult>
        setPrintValue(text: string): void
        subscribe(observer: Observer<Parameter<T>>): Subscription
        catchupAndSubscribe(observer: Observer<Parameter<T>>): Subscription
    }

    // a field of one of the plugin's boxes, a collection its boxes point into
    export interface Field {
        readonly fieldName: string
    }

    // a plain value field, written inside `edit`
    export interface Value<T extends number | boolean | string> extends Field, MutableObservableValue<T> {}

    // a pointer field, its target read with `boxes.targetOf` and written with `boxes.refer`
    export interface Pointer extends Field {
        defer(): void
        subscribe(observer: Observer<Pointer>): Subscription
        catchupAndSubscribe(observer: Observer<Pointer>): Subscription
    }

    // the device box or one of the plugin's own boxes, its uuid read with `boxes.uuidOf`
    export interface Box {
        readonly name: string
        field(name: string): Option<Field>
        // false once deleted (or undone)
        isAttached(): boolean
        // deletes it without renumbering the others of its collection (`boxes.remove` renumbers)
        delete(): void
    }

    // the plain fields by their schema field name, of the device or of one of the plugin's own boxes, written through `edit`
    export interface Fields {
        number(name: string, owner?: Box): Value<number>
        boolean(name: string, owner?: Box): Value<boolean>
        string(name: string, owner?: Box): Value<string>
        // a pointer by a path of names and array indices ("patterns.3.groove")
        pointer(path: string, owner?: Box): Pointer
    }

    // shown by its label, by one of the studio's icons when `icon` names one, or by the plugin's own `element`
    export interface Choice {
        readonly value: number | boolean
        readonly label: string
        readonly tooltip?: string
        readonly icon?: string
        readonly element?: HTMLElement
    }

    // a canvas in device pixels, drawn again on `update`
    export interface Canvas {
        readonly context: CanvasRenderingContext2D
        readonly devicePixelRatio: number
        readonly width: number
        readonly height: number
    }

    export interface Display {
        readonly element: HTMLCanvasElement
        readonly update: Exec
    }

    // a menu entry, `children` makes it a submenu, `shortcut` names one of the plugin's shortcuts (plugin.json)
    export interface MenuEntry {
        readonly label: string
        readonly checked?: boolean
        readonly selectable?: boolean
        readonly separatorBefore?: boolean
        readonly shortcut?: string
        readonly children?: Provider<ReadonlyArray<MenuEntry>>
        readonly action?: Exec
        // drawn as a header row: one of the studio's icons and a colour
        readonly header?: { readonly icon: string, readonly color: keyof typeof Colors }
    }

    // a plain number edited by dragging and typing: shown by `print` as value and unit
    export interface ValueLabel {
        readonly min: number
        readonly max: number
        readonly step: number
        readonly print: Func<number, readonly [value: string, unit: string]>
        readonly parse?: Func<string, Optional<number>>
        readonly get: Provider<number>
        readonly set: Procedure<number>
        readonly available?: Provider<boolean>
    }

    // one of `names`, chosen from a menu
    export interface ChoiceLabel {
        readonly names: ReadonlyArray<string>
        readonly get: Provider<int>
        readonly set: Procedure<int>
        readonly available?: Provider<boolean>
    }

    export interface AudioFile {
        readonly name: string
        readonly info: Option<{ readonly numFrames: int, readonly sampleRate: number }>
        readonly peaks: Option<Peaks>
    }

    export type AudioFileState =
        | { readonly type: "none" }
        | { readonly type: "file", readonly name: string }
        | { readonly type: "progress", readonly progress: unitValue }
        | { readonly type: "loaded", readonly name: string }
        | { readonly type: "error", readonly reason: string }

    // a sample's peaks: `paint` draws a channel's frames u0 to u1 into x0 to x1 and y0 to y1, v0 to v1 the level range
    export interface Peaks {
        readonly numFrames: int
        readonly numChannels: int
        paint(context: CanvasRenderingContext2D, channel: int, layout: PeaksLayout): void
    }

    export type PeaksLayout = {
        u0: number, u1: number, x0: number, x1: number, v0: number, v1: number, y0: number, y1: number
    }

    // the house controls
    export interface UI {
        // `offset` moves the knob down by that many em, `guide` sets how dragging snaps
        knob(parameter: Parameter<number>, options?: {
            readonly anchor?: unitValue
            readonly offset?: number
            // the title above the knob, the parameter's name unless given
            readonly label?: string
            readonly color?: keyof typeof Colors
            readonly guide?: ValueGuide.Options
        }): HTMLElement
        toggle(parameter: Parameter<boolean>): HTMLElement
        // one of `choices` for a parameter, a field (one undo step) or a model writing itself, framed unless told not
        radioGroup(target: Parameter<number> | Parameter<boolean>
                       | Value<number> | Value<boolean>
                       | MutableObservableValue<number | boolean>, choices: ReadonlyArray<Choice>, options?: {
            readonly framed?: boolean
            // the choices side by side in one frame
            readonly landscape?: boolean
            readonly color?: keyof typeof Colors
            readonly activeColor?: keyof typeof Colors
            // a class of the plugin's stylesheet on the group
            readonly className?: string
        }): HTMLElement
        // a menu choosing an integer parameter's value by its `names` (index 0 the first), with its automation menu
        parameterDropDown(parameter: Parameter<number>, names: ReadonlyArray<string>): HTMLElement
        // a menu choosing the string field's (or model's) value from `values`, shown by `label`, framed unless told not or
        // coloured by `color` and `activeColor`
        dropDown(field: Value<string> | MutableObservableValue<string>, values: ReadonlyArray<string>,
                 options?: {
                     readonly label?: Func<string, string>, readonly width?: string, readonly framed?: boolean
                     readonly color?: keyof typeof Colors, readonly activeColor?: keyof typeof Colors
                 }): HTMLElement
        canvas(paint: Procedure<Canvas>): Display
        // one of the studio's icons by its name (IconSymbol), coloured by the CSS colour of its parent
        icon(name: string): HTMLElement
        // a parameter's framed value to drag, centred, without value flyout, with its automation menu unless told not
        // a boolean's label toggles on click, `menu` names a number's values to choose from
        parameterLabel(parameter: Parameter<number> | Parameter<boolean>, options?: {
            readonly align?: "center" | "end"
            readonly menu?: ReadonlyArray<string>
            readonly flyout?: boolean
            // false leaves out the automation and MIDI learn menu
            readonly automation?: boolean
            // how dragging snaps and how far it travels
            readonly guide?: ValueGuide.Options
        }): HTMLElement
        // a plain number, redrawn when `observe` notifies (one of `project.subscribeToUpdates`, for example)
        valueLabel(spec: ValueLabel, observe: Func<Exec, Subscription>): HTMLElement
        choiceLabel(spec: ChoiceLabel, observe: Func<Exec, Subscription>): HTMLElement
        // typed values are clamped to `min` and `max` or passed through `guard`, `maxChars` sets its width, `strings`
        // shows and reads them (a pattern from 1)
        numberInput(target: Value<number> | Parameter<number> | MutableObservableValue<number>,
                    options?: {
                        readonly step?: number, readonly maxChars?: int, readonly min?: number, readonly max?: number
                        readonly guard?: Func<number, number>
                        readonly strings?: StringMapping<number>
                    }): HTMLElement
        // a field or a parameter (with automation menu) as text or icon, with `title` a labelled control like a knob
        checkbox(target: Value<boolean> | Parameter<boolean> | MutableObservableValue<boolean>,
                 content: string | { readonly icon: string, readonly label?: string },
                 options?: {
                     readonly framed?: boolean
                     readonly color?: keyof typeof Colors
                     readonly activeColor?: keyof typeof Colors
                     readonly title?: string
                     readonly rows?: ReadonlyArray<number>
                     // false keeps the default cursor
                     readonly pointer?: boolean
                     readonly tooltip?: string
                     // a class of the plugin's stylesheet on the checkbox
                     readonly className?: string
                 }): HTMLElement
        // the studio's soundfont of a soundfont file pointer and the preset at `presetIndex`: library, import, presets
        soundfont(file: Pointer, presetIndex: Value<number>): HTMLElement
        // the studio's Neural Amp Modeler model of a model pointer: browse TONE3000 or the hard drive, step through a pack
        neuralAmpModel(pointer: Pointer): HTMLElement
        // the house framed button with text or an icon, `onClick` makes its own edit (context.edit)
        // with `framed: false` and an element as content a plain house button (the Sampler's Editor button)
        button(content: string | { readonly icon: string } | HTMLElement, onClick: Procedure<MouseEvent>,
               options?: {
                   readonly color?: keyof typeof Colors, readonly activeColor?: keyof typeof Colors, readonly tooltip?: string
                   readonly framed?: boolean, readonly pointer?: boolean
               }): HTMLElement
        // opens a menu of `entries` below `anchor` (a table cell choosing a value)
        openMenu(anchor: HTMLElement, entries: ReadonlyArray<MenuEntry>): void
        // the house volume slider of a decibel parameter with its automation menu, markers long or short at a decibel
        volumeSlider(parameter: Parameter<number>,
                     options?: { readonly markers?: ReadonlyArray<{ readonly long: boolean, readonly decibel: number }> }): HTMLElement
        // the house column of a control: `title` above `content`, rows in em (the knob's by default)
        column(title: string, content: HTMLElement, options?: { readonly rows?: ReadonlyArray<number>, readonly color?: keyof typeof Colors }): HTMLElement
        // the house menu choosing the output a sidechain pointer listens to (a schema pointer of type "SideChain")
        sidechainButton(pointer: Pointer): HTMLElement
        // the sources a sidechain pointer can listen to as menu entries, choosing one refers it and runs `select` in one edit
        sidechainEntries(pointer: Pointer, select?: Exec): ReadonlyArray<MenuEntry>
        // the house drop zone of an audio file pointer: drop or choose a sample, `entries` added to its menu
        sampleDropZone(pointer: Pointer, entries?: Provider<ReadonlyArray<MenuEntry>>): HTMLElement
        // a folder of the openDAW sample library (`path` of folder names) loading into an audio file pointer, stock plugins only
        libraryMenu(pointer: Pointer, path: ReadonlyArray<string>, options?: { readonly separatorBefore?: boolean }): MenuEntry
        // the studio's sample drop on `drop`, its sample browser on a click on `browse`, its sample menu on `menu`
        sampleTarget(pointer: Pointer, elements: {
            readonly drop: HTMLElement, readonly browse?: HTMLElement, readonly menu?: HTMLElement
        }): void
        // entries the host shows in the device's menu, first unless `last`
        deviceMenu(entries: Provider<ReadonlyArray<MenuEntry>>, options?: { readonly last?: boolean }): void
        // `colored: false` leaves the colours to the plugin's stylesheet, `pointer` shows the pointer cursor
        // `tinyTriangle` marks it a menu, `color`, `activeColor` and `tooltip` replace the house colours, `stretch` fills
        // its cell
        menuButton(label: HTMLElement, entries: Provider<ReadonlyArray<MenuEntry>>,
                   options?: {
                       readonly colored?: boolean, readonly pointer?: boolean, readonly tinyTriangle?: boolean
                       readonly color?: keyof typeof Colors, readonly activeColor?: keyof typeof Colors
                       readonly tooltip?: string, readonly stretch?: boolean
                   }): HTMLElement
        // the plugin's own element changes the parameter: a number by dragging, the wheel and typing after a double click,
        // a boolean by a click, with the value flyout and the automation and MIDI learn menu, returned wrapped
        parameter(element: HTMLElement, parameter: Parameter<number> | Parameter<boolean>, options?: {
            // false leaves the value to the plugin, only the menu stays
            readonly change?: boolean
            readonly flyout?: boolean
            // false leaves out the automation and MIDI learn menu
            readonly automation?: boolean
            readonly guide?: ValueGuide.Options
            // the automation frame drawn that many px outside the element
            readonly offset?: number
        }): HTMLElement
        // a click on the plugin's element sets `value` in one edit
        choice<T extends number | boolean>(element: HTMLElement, target: Parameter<T> | Value<T>, value: T): Subscription
        // a press on the plugin's element opens the menu of `entries` below it, another press closes it
        menu(element: HTMLElement, entries: Provider<ReadonlyArray<MenuEntry>>): Subscription
        // the studio's floating text input at `anchor` (or at `at`, where a pointer is), resolves with the typed text,
        // rejects when cancelled
        floatingInput(anchor: HTMLElement, value: string, options?: {
            readonly unit?: string, readonly numeric?: boolean, readonly at?: { readonly clientX: number, readonly clientY: number }
        }): Promise<string>
        // Create Automation, or Remove Automation when it has a track, for the plugin's own menus
        automationEntries(parameter: Parameter<number> | Parameter<boolean>): ReadonlyArray<MenuEntry>
        // a menu shown as a value label, its text redrawn when `observe` notifies
        valueMenu(text: Provider<string>, entries: Provider<ReadonlyArray<MenuEntry>>, observe: Func<Exec, Subscription>): HTMLElement
        // `exclusive` keeps the menus of the elements around it closed
        contextMenu(element: HTMLElement, entries: Func<{ readonly clientX: number, readonly clientY: number }, ReadonlyArray<MenuEntry>>,
                    exclusive?: boolean): Subscription
        tooltip(element: HTMLElement, text: Provider<string>): Subscription
        // the studio's editor of the groove a pointer refers to (choosing it and its settings), drawn again when it changes
        grooveEditor(pointer: Pointer): HTMLElement
        // the groove a pointer field refers to: a menu choosing it, showing its name, `pointer` read again on `observe`
        grooveMenu(pointer: Provider<Pointer>, observe: Func<Exec, Subscription>): HTMLElement
        // samples, audio files and soundfonts dropped on `target` (`highlight` shows that it takes them): `locate` reads
        // where a drop lands at once and returns what takes the samples when they are ready, a soundfont goes to this
        // plugin's import module
        sampleDrop(target: HTMLElement, highlight: HTMLElement, locate: Func<DragEvent, Procedure<ReadonlyArray<Sample>>>): Subscription
        // the plugin's window of this device, brought to front when it is open, closed with the device or the project;
        // `content` builds it with a context of its own, ended when the window closes
        window(spec: { readonly title: string, readonly icon: string, readonly width: int, readonly height: int },
               content: Func<PluginEditorContext, HTMLElement>): void
        // an element in the device's header, beside its name
        header(element: HTMLElement): void
        // dragging `element` drags the sample `pointer` refers to, as the sample browser does (onto a track, a sampler)
        sampleSource(element: HTMLElement, pointer: Provider<Optional<Pointer>>): Subscription
        // the studio's notification, `origin` places it at an element
        notify(message: string, icon?: string, origin?: Element): void
        // a modal dialog: `content` builds its body with a context of its own, ended when the dialog closes
        dialog(spec: Dialog, content: Func<PluginEditorContext, HTMLElement>): void
        // the plugin's `label` opening the menu choosing the groove of `pointer`, the groove's name as its tooltip
        grooveButton(pointer: Provider<Pointer>, label: HTMLElement | string, options?: {
            readonly framed?: boolean, readonly color?: keyof typeof Colors, readonly tinyTriangle?: boolean
            readonly pointer?: boolean
        }): HTMLElement
    }

    // a button closes the dialog with `close`
    export interface Dialog {
        readonly headline: string
        readonly icon: string
        // the dialog grows with its content
        readonly growWidth?: boolean
        readonly buttons: ReadonlyArray<{ readonly text: string, readonly primary?: boolean, readonly action: Procedure<Exec> }>
    }
    // the notes of a region or clip, positions from its start
    export interface Notes {
        readonly kind: "region" | "clip"
        readonly duration: ppqn
        readonly notes: ReadonlyArray<Note>
    }
    // a note written by notes.export, positions and durations in ppqn
    export interface Note {
        readonly position: ppqn
        readonly duration: ppqn
        readonly pitch: int
        readonly velocity: unitValue
    }

    // what the editor reads from around its device
    export interface Project {
        readonly isPlaying: ObservableValue<boolean>
        // the name of the output a sidechain pointer listens to, none when it listens to nothing
        sidechainLabel(pointer: Pointer): Option<string>
        // the key of the project's key track at `position`, and its changes
        keyAt(position: ppqn): Harmony.Key
        subscribeToKeys(observer: Exec): Subscription
        // the chord of the project's chord track at `position`, and its changes
        chordAt(position: ppqn): Option<Harmony.Chord>
        subscribeToChords(observer: Exec): Subscription
        // the name of the groove a pointer refers to, "None" without one
        grooveName(pointer: Pointer): string
        // a transient value the device reads at `key`, not stored (a string plucked while it is tuned)
        override(key: int, value: number | boolean): void
        // the seconds of the audio file a pointer refers to, none without one
        audioFileSeconds(pointer: Pointer): Option<number>
        // the sample a pointer refers to: its name, once loaded its frames and its peaks
        audioFile(pointer: Pointer): Option<AudioFile>
        // notified when the pointer changes and while its sample loads
        subscribeAudioFile(pointer: Pointer, observer: Procedure<AudioFileState>): Subscription
        // the sample rate the studio's audio runs at
        readonly sampleRate: number
        readonly position: ObservableValue<ppqn>
        // where a pattern change takes effect: the next bar while playing, none when stopped
        nextBar(): Option<ppqn>
        // the integers or floats the device broadcasts on its address extended by `key`, on its own address without one
        integers(key: Optional<int>, procedure: Procedure<Int32Array>): Subscription
        floats(key: Optional<int>, procedure: Procedure<Float32Array>): Subscription
        // a single float the device broadcasts (a phase), not an array
        float(key: Optional<int>, procedure: Procedure<number>): Subscription
        // plays a note on the device's unit until the returned terminable ends it (a pad or a key auditioned), or
        // for `duration` when given
        audition(pitch: int, velocity: unitValue, duration?: ppqn): Terminable
        // the unit, without its effects, as a local instrument preset of this plugin
        savePreset(spec: { readonly uuid: string, readonly name: string, readonly description: string }): Promise<void>
        // the key of the Playfield pad the device plays on, none outside a pad
        padKey(): Option<int>
        // the tempo in bpm at a position, and a notification when the tempo map changes
        tempoAt(position: ppqn): number
        subscribeToTempo(observer: Exec): Subscription
        // the name the unit's input gives a note (a Playfield pad), none for a plain instrument
        noteName(note: int): Option<string>
        // any edit of the project, once per frame
        subscribeToUpdates(observer: Exec): Subscription
        // the notes the unit plays now (its input and the playing regions), and their changes
        isNoteOn(key: int): boolean
        subscribeToNotes(observer: Exec): Subscription
        // the project's tempo in bpm
        readonly bpm: ObservableValue<number>
        // plays the sample an audio file pointer refers to in the sample preview, stops it when it plays
        previewSample(pointer: Pointer): void
        stopPreview(): void
        // inside an edit: the uuid of the project's audio file of a library sample, made when the project has none
        useSample(sample: Sample): string
        // the frames of the sample an audio file pointer refers to, none without one or when it cannot be loaded
        sampleFrames(pointer: Pointer): Promise<Option<AudioData>>
        // a note region at the playhead (or a clip in the first free slot) on the unit's first notes track, in one edit,
        // false without a notes track
        exportNotes(name: string, duration: ppqn, notes: ReadonlyArray<Note>, target?: "region" | "clip"): boolean
        // the notes of the first selected note region or clip, none without one
        selectedNotes(): Option<Notes>
    }

    // the plugin's own boxes in a collection field, as the script context has them
    export interface Boxes {
        collect(field: Field): ReadonlyArray<Box>
        append(name: string, field: Field, procedure?: Procedure<Box>): Box
        move(box: Box, index: int): void
        remove(box: Box): void
        uuidOf(box: Box): string
        // the uuid of the box a pointer refers to (or of the box of the field it refers to), none if it refers to nothing
        targetOf(pointer: Pointer): Optional<string>
        // the field of one of the plugin's boxes a pointer refers to (a group's zones), none otherwise
        targetField(pointer: Pointer): Optional<Field>
        // refers `pointer` to the box with `uuid` or to a field of the plugin's boxes, defers it when it may not point there
        refer(pointer: Pointer, target: Optional<string> | Field): void
        // inside an edit: the project's audio file with `uuid` goes when nothing uses it any more
        releaseSample(uuid: string): void
    }

    // tells clipboard data of the expected shape
    export type Valid<T> = (value: unknown) => value is T

    // the studio's clipboard, entries of the plugin's own types carry JSON
    export interface Clipboard {
        write(type: string, data: unknown): void
        // Cmd+C and Cmd+V while `element` holds the focus
        install<T>(element: HTMLElement, type: string, valid: Valid<T>, handler: {
            readonly canCopy: Provider<boolean>
            // whether a paste has a target, by default always
            readonly canPaste?: Provider<boolean>
            readonly copy: Provider<Option<T>>
            readonly paste: Procedure<T>
        }): Subscription
        // whether the clipboard holds an entry of `type` for a menu's paste entry, and that paste
        pastable<T>(type: string, valid: Valid<T>): boolean
        paste<T>(type: string, valid: Valid<T>, apply: Procedure<T>): void
        // whether `value` has the shape of `template`: the same keys and list lengths, the same type at every leaf
        matches(template: unknown, value: unknown): boolean
        // an entry of the plugin's own binary format on the system clipboard, and reading it back
        writeBytes(type: string, data: ArrayBufferLike): Promise<void>
        readBytes(type: string): Promise<Option<ArrayBufferLike>>
    }

    // the plugin's shortcuts, declared in plugin.json so they are listed and can be rebound
    export interface Shortcuts {
        on(element: HTMLElement, id: string, action: Provider<boolean>): Subscription
    }

    export interface Theme {
        // `brightness` shifts the lightness in percent points
        color(name: keyof typeof Colors, opacity?: number, brightness?: number): string
        // the display's stroke colour
        display(opacity?: number): string
        // the display's fill colour, for dots and marks
        displayFill(): string
        // the display's grid colour
        grid(opacity?: number): string
        // the house font for a canvas at `size` pixels, `weight` a CSS weight or true for bold
        font(size: number, weight?: number | boolean): string
    }
}
