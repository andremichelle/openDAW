import type {ControlSource, int, JSONValue, Optional, unitValue, UUID} from "@opendaw/lib-std"
import type {Harmony, Interpolation, ppqn} from "@opendaw/lib-dsp"
import type {GrooveMappings, PluginEditorContext, Sample, SoundfontBank} from "@opendaw/studio-adapters"
import type {AddressLayout, UpdateTask} from "@opendaw/lib-box"
import type {Colors} from "@opendaw/studio-enums"

export type FrameTasks = ReadonlyArray<UpdateTask<Record<string, unknown>>>

// The messages between the studio and a plugin editor in a sandboxed frame (plans/done/opendaw-plugin-ui.md, section 9.1)
export namespace FrameProtocol {
    // a parameter by the field keys of its address joined by dots, the same in the studio and in the frame
    export type Controlled = { readonly key: string, readonly value: unitValue }
    export type Sources = { readonly key: string, readonly sources: ReadonlyArray<ControlSource> }
    export type Font = { readonly weight: number, readonly bytes: ArrayBuffer }

    export type Init = {
        readonly type: "init"
        readonly editor: string
        readonly schemas: ReadonlyArray<unknown>
        readonly ownTypes: ReadonlyArray<string>
        readonly device: UUID.Bytes
        readonly tasks: FrameTasks
        readonly controlled: ReadonlyArray<Controlled>
        readonly sources: ReadonlyArray<Sources>
        readonly sampleRate: number
        readonly development: boolean
        readonly fontFamily: string
        readonly fonts: ReadonlyArray<Font>
        // the inherited styles of the place the frame stands in (font size, colour)
        readonly inherited: string
        // the plugin's working shortcuts by id, rebound ones included
        readonly shortcuts: ReadonlyArray<{ readonly id: string, readonly shortcut: JSONValue }>
        // a dialog's or window's frame builds the editor module's export `name` instead of the editor
        // an import's frame gets the import module as `editor` and builds nothing
        readonly view: Optional<View>
    }

    export type View = { readonly kind: "dialog" | "window" | "import", readonly name: string, readonly input: JSONValue }

    export type Transport = {
        readonly type: "transport", readonly isPlaying: boolean, readonly position: ppqn, readonly bpm: number,
        readonly nextBar: Optional<ppqn>
    }

    // the key track's keys and the chord track's resolved chords, mirrored to answer keyAt and chordAt
    export type Keys = {
        readonly type: "keys", readonly enabled: boolean, readonly key: Harmony.Key,
        readonly events: ReadonlyArray<{ readonly position: ppqn, readonly key: Harmony.Key }>
    }
    export type Chords = {
        readonly type: "chords", readonly enabled: boolean,
        readonly events: ReadonlyArray<{ readonly position: ppqn, readonly complete: ppqn, readonly chord: Optional<Harmony.Chord> }>
    }

    // the tempo map: the project's bpm and the tempo track's events, none without a tempo track
    export type Tempo = {
        readonly type: "tempo", readonly bpm: number, readonly events: Optional<ReadonlyArray<{
            readonly position: ppqn, readonly index: int, readonly value: number, readonly interpolation: Interpolation
        }>>
    }

    // `automated` names the parameters with an automation track by key, `padKey` the Playfield pad of the device
    export type Unit = {
        readonly type: "unit", readonly noteNames: ReadonlyArray<Optional<string>>, readonly hasNotesTrack: boolean,
        readonly selectedNotes: Optional<PluginEditorContext.Notes>, readonly automated: ReadonlyArray<string>,
        readonly padKey: Optional<int>
    }

    // `action` marks an entry the studio triggers when the frame names its index path
    export type Groove = { readonly key: string, readonly name: string, readonly entries: ReadonlyArray<MenuData> }

    // a sidechain pointer's label and the sources it can listen to, `address` the output a source refers to
    export type SidechainSource =
        | { readonly type: "header", readonly label: string, readonly color: keyof typeof Colors }
        | { readonly type: "group", readonly label: string, readonly children: ReadonlyArray<SidechainSource> }
        | { readonly type: "source", readonly label: string, readonly address: AddressLayout }
    export type Sidechain = { readonly key: string, readonly label: Optional<string>, readonly sources: ReadonlyArray<SidechainSource> }

    export type Peaks = {
        readonly stages: ReadonlyArray<{ readonly shift: int, readonly numPeaks: int, readonly dataOffset: int }>
        readonly data: ReadonlyArray<Int32Array>, readonly numFrames: int, readonly numChannels: int
    }

    // the audio file an audio file pointer refers to, its peaks once loaded
    export type AudioFile = {
        readonly key: string, readonly seconds: Optional<number>, readonly name: Optional<string>,
        readonly info: Optional<{ readonly numFrames: int, readonly sampleRate: number }>, readonly peaks: Optional<Peaks>
    }

    // what the studio drags: a frame cannot read its drag data, files from the desktop the frame sees itself
    export type DragKind = "none" | "sample" | "soundfont" | "other"
    export type SoundfontMenu = "soundfonts" | "presets"
    export type NamAction = "previous" | "next" | "info" | "tone3000" | "local"
    export type GrooveEditorMenu = "chooser" | "type" | "duration" | "members"
    export type GrooveStackAction = "remove" | "reveal" | "move"
    export type GrooveMenu = { readonly label: string, readonly menu: ReadonlyArray<MenuData> }
    // `id` changes with the groove and its type, `warp` is the curve sampled over one cell, normalised
    export type GrooveEditor = {
        readonly chooser: GrooveMenu, readonly shared: int
        readonly groove: Optional<{
            readonly id: string, readonly type: GrooveMenu, readonly duration: Optional<GrooveMenu>
            readonly parameters: ReadonlyArray<{
                readonly slot: GrooveMappings.Name, readonly unit: number, readonly controlled: number
            }>
            readonly seed: Optional<{ readonly value: number, readonly max: int }>, readonly offset: Optional<number>
            readonly cellDuration: number, readonly curve: ReadonlyArray<number>
            readonly stack: Optional<{ readonly names: ReadonlyArray<string>, readonly members: ReadonlyArray<MenuData> }>
        }>
    }

    export type StreamKind = "integers" | "floats" | "float"

    // a menu entry as data, `action` names the entry's procedure in the frame
    export type MenuData = {
        readonly label: string
        readonly checked?: boolean
        readonly selectable?: boolean
        readonly separatorBefore?: boolean
        readonly shortcut?: string
        readonly icon?: string
        readonly header?: { readonly icon: string, readonly color: string }
        readonly children?: ReadonlyArray<MenuData>
        readonly action?: number
    }

    // a context menu's part: the plugin's entries or the automation and MIDI learn menu of a parameter
    export type MenuSection =
        | { readonly type: "entries", readonly entries: ReadonlyArray<MenuData> }
        | { readonly type: "parameter", readonly key: string }

    export type KeyInit = {
        readonly key: string, readonly code: string, readonly metaKey: boolean, readonly ctrlKey: boolean,
        readonly shiftKey: boolean, readonly altKey: boolean, readonly repeat: boolean
    }

    export type WheelInit = {
        readonly deltaX: number, readonly deltaY: number, readonly deltaMode: number, readonly clientX: number,
        readonly clientY: number, readonly metaKey: boolean, readonly ctrlKey: boolean, readonly shiftKey: boolean,
        readonly altKey: boolean
    }

    export type Tooltip =
        | { readonly kind: "text", readonly text: string, readonly clientX: number, readonly clientY: number }
        | { readonly kind: "value", readonly value: string, readonly unit: string, readonly clientX: number, readonly clientY: number }

    export type HostMessage =
        | Init
        | { readonly type: "updates", readonly tasks: FrameTasks }
        | { readonly type: "controlled" } & Controlled
        | { readonly type: "sources" } & Sources
        | { readonly type: "terminate" }
        | { readonly type: "text-input", readonly id: number, readonly accepted: boolean, readonly value: string }
        | { readonly type: "menu-action", readonly id: number, readonly action: number }
        | { readonly type: "menu-closed", readonly id: number }
        | { readonly type: "wheel-controls", readonly enabled: boolean }
        | Transport
        | Keys
        | Chords
        | Tempo
        | Unit
        | { readonly type: "grooves", readonly grooves: ReadonlyArray<Groove> }
        // any edit of the project, once per frame
        | { readonly type: "updated" }
        | { readonly type: "stream", readonly id: int, readonly values: Int32Array | Float32Array | number }
        // the studio's clipboard entry of a type the frame watches, its data as JSON text
        | { readonly type: "clipboard", readonly entryType: string, readonly json: string }
        | { readonly type: "clipboard-data", readonly id: int, readonly json: Optional<string> }
        | { readonly type: "bytes", readonly id: int, readonly data: Optional<ArrayBuffer> }
        | { readonly type: "header-click" }
        | { readonly type: "dialog-button", readonly index: int }
        // a value the dialog `id` this frame opened sends
        | { readonly type: "dialog-output", readonly id: int, readonly value: JSONValue }
        | {
        readonly type: "frames", readonly id: int,
        readonly frames: Optional<{ readonly sampleRate: number, readonly numberOfFrames: int, readonly channels: ReadonlyArray<Float32Array> }>
    }
        | { readonly type: "service-result", readonly id: int, readonly samples: ReadonlyArray<Sample>, readonly error: Optional<string> }
        // a soundfont the studio read, none when its reader cannot be loaded
        | { readonly type: "soundfont", readonly id: int, readonly bank: Optional<SoundfontBank.Bank>, readonly error: Optional<string> }
        // a notifier dialog's answer, true for an approve's approve, and the cancel of a progress
        | { readonly type: "notifier-answer", readonly id: int, readonly approved: boolean }
        | { readonly type: "notifier-cancel", readonly id: int }
        // the files of a picker, or the name a file was saved under, `aborted` when it was cancelled
        | {
        readonly type: "files-result", readonly id: int, readonly files: ReadonlyArray<File>, readonly name: string,
        readonly error: Optional<string>, readonly aborted: boolean
    }
        | { readonly type: "worker-result", readonly id: int, readonly output: Optional<ArrayBuffer>, readonly error: Optional<string> }
        // `soundfonts` tells whether the plugin's import module takes a dropped soundfont
        | { readonly type: "drag", readonly kind: DragKind, readonly soundfonts: boolean }
        | { readonly type: "drop-samples", readonly id: int, readonly samples: ReadonlyArray<Sample> }
        // a folder of the sample library for the audio file pointer `key`, `action` marks a sample to load
        | { readonly type: "library", readonly key: string, readonly path: string, readonly entries: ReadonlyArray<MenuData> }
        // the soundfont panel of the soundfont pointer `key`: its labels and its two menus, an `action` marks a choice
        | {
        readonly type: "soundfont-state", readonly key: string, readonly soundfont: string
        readonly preset: Optional<{ readonly name: string, readonly index: int }>, readonly count: Optional<int>
        readonly soundfonts: ReadonlyArray<MenuData>, readonly presets: ReadonlyArray<MenuData>
    }
        // the model panel of the Neural Amp Modeler pointer `key`: TONE3000's logo, its labels and the model menu
        | {
        readonly type: "nam-state", readonly key: string, readonly logo: string, readonly pack: Optional<string>
        readonly model: { readonly text: string, readonly empty: boolean }
        readonly steps: { readonly previous: boolean, readonly next: boolean }
        readonly loaded: boolean, readonly menu: ReadonlyArray<MenuData>
    }
        // the groove editor of the groove pointer `key`, `groove` is none without a groove
        | { readonly type: "groove-editor", readonly key: string, readonly editor: GrooveEditor }
        // the keys of the unit's notes that sound, while the frame watches them
        | { readonly type: "notes", readonly on: ReadonlyArray<int> }
        | { readonly type: "select-result", readonly id: int, readonly index: Optional<int> }
        // the presets the plugin brings along, then the one the device has
        | { readonly type: "presets", readonly list: ReadonlyArray<PluginEditorContext.PresetEntry> }
        | { readonly type: "preset", readonly current: Optional<PluginEditorContext.Preset> }
        | { readonly type: "preset-saved", readonly id: int, readonly error: Optional<string> }
        | { readonly type: "sidechains", readonly sidechains: ReadonlyArray<Sidechain> }
        | { readonly type: "audio-file" } & AudioFile
        | { readonly type: "audio-file-state", readonly key: string, readonly state: PluginEditorContext.AudioFileState }
        // an import frame's soundfont, `existing` tells whether the device had one
        | { readonly type: "import-soundfont", readonly bank: SoundfontBank.Bank, readonly name: string, readonly existing: boolean }

    // `positions` sets parameters at a later position (the next bar) by key, `releases` go when nothing points at them
    export type Transaction = {
        readonly type: "transaction", readonly tasks: FrameTasks, readonly mark: boolean,
        readonly positions: ReadonlyArray<{ readonly key: string, readonly position: number }>,
        readonly samples: ReadonlyArray<Sample>, readonly releases: ReadonlyArray<string>
    }

    export type FrameMessage =
        | { readonly type: "ready" }
        // the end of an import, `imported` false when the plugin declined or the user cancelled
        | { readonly type: "import-done", readonly imported: boolean, readonly error: Optional<string> }
        | { readonly type: "size", readonly width: number, readonly height: number }
        | Transaction
        | { readonly type: "mark" }
        | { readonly type: "undo" }
        | { readonly type: "preset-step", readonly direction: -1 | 1 }
        | { readonly type: "preset-choose", readonly index: int }
        | { readonly type: "preset-reset" }
        | { readonly type: "preset-mix", readonly parts: ReadonlyArray<{ readonly index: int, readonly paths: ReadonlyArray<string> }> }
        | { readonly type: "revert" }
        | { readonly type: "error", readonly message: string }
        | { readonly type: "restart", readonly message: string }
        | { readonly type: "key", readonly kind: "keydown" | "keyup", readonly init: KeyInit }
        | { readonly type: "wheel", readonly init: WheelInit }
        | { readonly type: "tooltip", readonly phase: "show" | "update", readonly tooltip: Tooltip }
        | { readonly type: "tooltip-hide", readonly kind: Tooltip["kind"] }
        | {
        readonly type: "text-input", readonly id: number, readonly x: number, readonly y: number, readonly value: string,
        readonly unit: string, readonly numeric: boolean
    }
        // a menu opened at x, y (below the element that opened it)
        | { readonly type: "menu", readonly id: number, readonly x: number, readonly y: number, readonly entries: ReadonlyArray<MenuData> }
        | { readonly type: "menu-close", readonly id: number }
        | { readonly type: "stream-open", readonly id: int, readonly kind: StreamKind, readonly key: Optional<int> }
        | { readonly type: "stream-close", readonly id: int }
        | {
        readonly type: "export-notes", readonly name: string, readonly duration: ppqn,
        readonly notes: ReadonlyArray<PluginEditorContext.Note>, readonly target: Optional<"region" | "clip">
    }
        | { readonly type: "groove-choose", readonly key: string, readonly path: ReadonlyArray<int> }
        | { readonly type: "clipboard-watch", readonly entryType: string }
        | { readonly type: "clipboard-write", readonly entryType: string, readonly json: string }
        // `menu` reads the system clipboard first like a menu's Paste and tells when nothing could be pasted
        | { readonly type: "clipboard-read", readonly id: int, readonly entryType: string, readonly menu: boolean }
        | { readonly type: "clipboard-result", readonly id: int, readonly pasted: boolean }
        | { readonly type: "bytes-write", readonly entryType: string, readonly data: ArrayBuffer }
        | { readonly type: "bytes-read", readonly id: int, readonly entryType: string }
        // the device menu's entries before and after the studio's own, sent again when they change
        | {
        readonly type: "device-menu", readonly id: number, readonly first: ReadonlyArray<MenuData>,
        readonly last: ReadonlyArray<MenuData>
    }
        // the button the editor puts in the device's header, drawn by the studio
        | { readonly type: "header", readonly label: string }
        | { readonly type: "notify", readonly message: string, readonly icon: Optional<string> }
        | {
        readonly type: "notifier-info", readonly id: int, readonly headline: Optional<string>, readonly message: string,
        readonly okText: Optional<string>
    }
        | {
        readonly type: "notifier-approve", readonly id: int, readonly headline: Optional<string>, readonly message: string,
        readonly approveText: Optional<string>, readonly cancelText: Optional<string>
    }
        | {
        readonly type: "notifier-progress", readonly id: int, readonly headline: string, readonly message: Optional<string>,
        readonly progress: Optional<number>, readonly cancelable: boolean, readonly delayed: boolean
    }
        | { readonly type: "notifier-update", readonly id: int, readonly message: Optional<string>, readonly progress: Optional<number> }
        // ends a progress, or closes an info whose request was aborted
        | { readonly type: "notifier-close", readonly id: int }
        | { readonly type: "automation", readonly key: string, readonly create: boolean }
        | { readonly type: "override", readonly key: int, readonly value: number | boolean }
        // a note held until `audition-stop` with its id, or played for `duration`
        | { readonly type: "audition", readonly id: int, readonly pitch: int, readonly velocity: number, readonly duration: Optional<ppqn> }
        | { readonly type: "audition-stop", readonly id: int }
        | { readonly type: "preview-sample", readonly key: string }
        | { readonly type: "stop-preview" }
        | { readonly type: "save-preset", readonly id: int, readonly uuid: string, readonly name: string, readonly description: string }
        | { readonly type: "notes-watch", readonly watch: boolean }
        | {
        readonly type: "select", readonly id: int, readonly headline: string, readonly message: string,
        readonly choices: ReadonlyArray<string>, readonly okText: Optional<string>
    }
        // a drop on a sample drop target: dropped `files`, else the studio's drag, answered with `drop-samples`
        | { readonly type: "sample-drop", readonly id: int, readonly files: ReadonlyArray<File> }
        // the studio's sample selection of the audio file pointer `key`
        | {
        readonly type: "sample-target", readonly key: string, readonly action: "drop" | "browse" | "record" | "remove",
        readonly files: ReadonlyArray<File>, readonly shift: boolean
    }
        // a drag of the sample the pointer `key` refers to started in the frame
        | { readonly type: "sample-source", readonly key: string }
        | { readonly type: "library-watch", readonly key: string, readonly path: ReadonlyArray<string> }
        | { readonly type: "library-choose", readonly key: string, readonly path: string, readonly choice: ReadonlyArray<int> }
        // the soundfont panel of the pointer `key` and the preset field `preset`, shown or gone
        | { readonly type: "soundfont-watch", readonly key: string, readonly preset: string, readonly watch: boolean }
        | { readonly type: "soundfont-choose", readonly key: string, readonly menu: SoundfontMenu, readonly choice: ReadonlyArray<int> }
        // the model panel of the pointer `key`, shown or gone, a choice of its menu and its buttons
        | { readonly type: "nam-watch", readonly key: string, readonly watch: boolean }
        | { readonly type: "nam-choose", readonly key: string, readonly choice: ReadonlyArray<int> }
        | { readonly type: "nam-action", readonly key: string, readonly action: NamAction }
        // the groove editor of the pointer `key`, shown or gone, a choice of one of its menus
        | { readonly type: "groove-editor-watch", readonly key: string, readonly watch: boolean }
        | { readonly type: "groove-editor-choose", readonly key: string, readonly menu: GrooveEditorMenu, readonly choice: ReadonlyArray<int> }
        // a groove parameter's unit value (`mark` ends the undo step), the end of a drag
        | { readonly type: "groove-editor-parameter", readonly key: string, readonly slot: string, readonly unit: number, readonly mark: boolean }
        | { readonly type: "groove-editor-mark", readonly key: string }
        | { readonly type: "groove-editor-number", readonly key: string, readonly target: "seed" | "offset", readonly value: number }
        | { readonly type: "groove-editor-stack", readonly key: string, readonly action: GrooveStackAction, readonly index: int, readonly target: int }
        | {
        readonly type: "dialog", readonly id: int, readonly name: string, readonly headline: string, readonly icon: string,
        readonly growWidth: boolean, readonly input: JSONValue
    }
        | {
        readonly type: "window", readonly name: string, readonly title: string, readonly icon: string,
        readonly width: int, readonly height: int
    }
        // the buttons of a dialog's view, its output and its close
        | { readonly type: "view-buttons", readonly buttons: ReadonlyArray<{ readonly text: string, readonly primary: boolean }> }
        | { readonly type: "view-output", readonly value: JSONValue }
        | { readonly type: "dialog-close" }
        | { readonly type: "sample-frames", readonly id: int, readonly key: string }
        | { readonly type: "read-soundfont", readonly id: int, readonly data: ArrayBuffer }
        | {
        readonly type: "open-files", readonly id: int, readonly types: ReadonlyArray<PluginEditorContext.FileType>,
        readonly multiple: boolean
    }
        | {
        readonly type: "save-file", readonly id: int, readonly data: ArrayBuffer, readonly suggestedName: Optional<string>,
        readonly types: ReadonlyArray<PluginEditorContext.FileType>
    }
        // the editor worker `file` the studio runs for the frame as `worker`, its calls and their aborts
        | { readonly type: "worker-start", readonly worker: int, readonly file: string }
        | {
        readonly type: "worker-call", readonly worker: int, readonly id: int, readonly method: string, readonly input: ArrayBuffer,
        readonly maxResultBytes: int
    }
        | { readonly type: "worker-abort", readonly id: int }
        | { readonly type: "worker-end", readonly worker: int }
        | { readonly type: "import-sample", readonly id: int, readonly name: string, readonly data: ArrayBuffer }
        | { readonly type: "import-files", readonly id: int, readonly files: ReadonlyArray<File> }
        // the studio's recorder, answered with the saved recording or none
        | { readonly type: "record-sample", readonly id: int }
        | { readonly type: "file-samples", readonly id: int, readonly folder: ReadonlyArray<string>, readonly samples: ReadonlyArray<Sample> }
        // the loading states of the audio file pointer `key` while `watch`
        | { readonly type: "audio-file-watch", readonly key: string, readonly watch: boolean }
        // `exclusive` keeps the studio's menus around the frame out
        | {
        readonly type: "context-menu", readonly id: number, readonly clientX: number, readonly clientY: number,
        readonly sections: ReadonlyArray<MenuSection>, readonly exclusive: boolean
    }

    export const keyOf = (fieldKeys: ArrayLike<number>): string => Array.from(fieldKeys).join(".")
}
