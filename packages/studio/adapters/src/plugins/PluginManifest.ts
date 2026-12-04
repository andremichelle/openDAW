import {BoxSchema, PointerTypes} from "@opendaw/lib-box"

// a key of a plugin's editor, listed with the studio's shortcuts so it can be rebound: a key code (as KeyboardEvent.code
// or "DeleteAction") with its modifiers
export type PluginShortcut = {
    readonly code: string
    readonly ctrl?: boolean
    readonly shift?: boolean
    readonly alt?: boolean
    readonly description: string
}

// what a new device of the plugin starts with, by field path: a value, a reset value, a random integer from min up to
// max (excluded), or a project box the host names ("groove": the project's shuffle groove)
export type PluginCreateValue = number | boolean | string
    | { readonly type: "init", readonly value: number | boolean | string }
    | { readonly type: "random", readonly min: number, readonly max: number }
    | { readonly type: "refer", readonly target: string }

// the facts the studio knows about a plugin before loading it (crates/stock-devices/*/plugin.json)
// one of the plugin's own boxes a new device starts with: appended to the device's field `into`, its fields set by path
export type PluginCreateBox = {
    readonly box: string
    readonly into: string
    readonly values?: Readonly<Record<string, PluginCreateValue>>
}

export type PluginManifest = {
    readonly id: string
    readonly key: string // the name scripts, presets and the device factories use
    readonly version?: string // major.minor.patch, every plugin with a schema has one
    readonly kind: "instrument" | "audio-effect" | "midi-effect"
    readonly name: string
    readonly icon: string // an IconSymbol name
    readonly brief: string
    readonly description: string
    readonly manual: string
    readonly tags: ReadonlyArray<string>
    readonly boxType: string
    readonly module: string // the dsp module file under the engine's plugin folder
    readonly workers?: ReadonlyArray<string> // worker module files next to it, a device reaches them by index
    readonly editorWorkers?: ReadonlyArray<string> // standalone wasm modules its editor runs in workers (ui.wasmWorker)
    readonly editor?: string // the editor module of its controls area, else the generic controls
    readonly script?: string // the script module extending its script facade, else the one from its schema
    readonly migrate?: string // the module upgrading its older boxes
    readonly shortcuts?: Readonly<Record<string, PluginShortcut>> // its editor's keys by id
    readonly create?: Readonly<Record<string, PluginCreateValue>> // what a new device starts with, by field path
    readonly createBoxes?: ReadonlyArray<PluginCreateBox> // own boxes a new device starts with, in this order
    readonly accepts?: ReadonlyArray<"soundfont"> // what the studio hands its import module (a dropped soundfont)
    readonly import?: string // the module turning what it accepts into its boxes
    readonly schema?: BoxSchema<PointerTypes> // the copy of its device box from schema.json
    readonly boxes?: ReadonlyArray<BoxSchema<PointerTypes>> // the copies of its other box types from schema.json
}
