import type {ControlSource, int, JSONValue, Optional, unitValue, UUID} from "@opendaw/lib-std"
import type {Harmony, Interpolation, ppqn} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import type {UpdateTask} from "@opendaw/lib-box"

export type FrameTasks = ReadonlyArray<UpdateTask<Record<string, unknown>>>

// The messages between the studio and a plugin editor in a sandboxed frame (plans/opendaw-plugin-ui.md, section 9.1)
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
        readonly fontFamily: string
        readonly fonts: ReadonlyArray<Font>
        // the inherited styles of the place the frame stands in (font size, colour)
        readonly inherited: string
        // the plugin's working shortcuts by id, rebound ones included
        readonly shortcuts: ReadonlyArray<{ readonly id: string, readonly shortcut: JSONValue }>
    }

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

    // what the studio knows of the unit, sent again when it changes
    export type Unit = {
        readonly type: "unit", readonly noteNames: ReadonlyArray<Optional<string>>, readonly hasNotesTrack: boolean,
        readonly selectedNotes: Optional<PluginEditorContext.Notes>
    }

    // the groove pointers of the plugin's boxes by address: the groove's name and the menu choosing it, `action` marks
    // an entry the studio triggers when the frame names its index path
    export type Groove = { readonly key: string, readonly name: string, readonly entries: ReadonlyArray<MenuData> }

    export type StreamKind = "integers" | "floats" | "float"

    // a menu entry as data, `action` names the entry's procedure in the frame
    export type MenuData = {
        readonly label: string
        readonly checked?: boolean
        readonly selectable?: boolean
        readonly separatorBefore?: boolean
        readonly shortcut?: string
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

    // `positions` names the parameters a pattern change sets at a later position (the next bar), by key
    export type Transaction = {
        readonly type: "transaction", readonly tasks: FrameTasks, readonly mark: boolean,
        readonly positions: ReadonlyArray<{ readonly key: string, readonly position: number }>
    }

    export type FrameMessage =
        | { readonly type: "ready" }
        | { readonly type: "size", readonly width: number, readonly height: number }
        | Transaction
        | { readonly type: "mark" }
        | { readonly type: "revert" }
        | { readonly type: "error", readonly message: string }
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
        // `exclusive` keeps the studio's menus around the frame out
        | {
        readonly type: "context-menu", readonly id: number, readonly clientX: number, readonly clientY: number,
        readonly sections: ReadonlyArray<MenuSection>, readonly exclusive: boolean
    }

    export const keyOf = (fieldKeys: ArrayLike<number>): string => Array.from(fieldKeys).join(".")
}
