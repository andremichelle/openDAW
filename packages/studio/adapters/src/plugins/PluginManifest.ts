import {UUID} from "@opendaw/lib-std"
import {BoxSchema, PointerTypes} from "@opendaw/lib-box"

/** a key code (as KeyboardEvent.code or "DeleteAction") with its modifiers, listed so it can be rebound */
export type PluginShortcut = {
    /** the key, as KeyboardEvent.code */
    readonly code: string
    /** with Ctrl, Cmd on a Mac */
    readonly ctrl?: boolean
    /** with Shift */
    readonly shift?: boolean
    /** with Alt */
    readonly alt?: boolean
    /** listed in the studio's shortcuts */
    readonly description: string
}

/** by field path: a value, a reset value, a random integer from min up to max (excluded), or a box: one the host names, one of `createBoxes` by its id, or the `device` */
export type PluginCreateValue = number | boolean | string
    | { readonly type: "init", readonly value: number | boolean | string }
    | { readonly type: "random", readonly min: number, readonly max: number }
    | { readonly type: "refer", readonly target: string, readonly field?: string }

/** one of the plugin's own boxes a new device starts with, appended to the device's field `into` */
export type PluginCreateBox = {
    /** the name of the box type */
    readonly box: string
    /** the name later entries refer to it by */
    readonly id?: string
    /** the path of the collection field of the device box */
    readonly into: string
    /** the values of its fields by path */
    readonly values?: Readonly<Record<string, PluginCreateValue>>
}

/** plugin.json */
export type PluginManifest = {
    /** `<vendor>.<name>`, never changes */
    readonly id: string
    /** the name scripts, presets and the device factories use */
    readonly key: string
    /** major.minor.patch, every plugin with a schema has one */
    readonly version?: string
    /** the content address of the .odplug it came from, set by openDAW and part of its box names, absent for a stock plugin */
    readonly build?: UUID.String
    /** what kind of device it is */
    readonly kind: "instrument" | "audio-effect" | "midi-effect"
    /** shown in the device browser and on the device */
    readonly name: string
    /** an IconSymbol name */
    readonly icon: string
    /** a few words shown in the device browser */
    readonly brief: string
    /** a sentence or two shown in the device browser */
    readonly description: string
    /** the license it is shared under as SPDX names it (MIT, GPL-3.0-or-later) */
    readonly license?: string
    /** the url of the plugin's manual, empty without one */
    readonly manual: string
    /** words the device browser filters by */
    readonly tags: ReadonlyArray<string>
    /** the name of the device box type, `<id>:<Name>DeviceBox` */
    readonly boxType: string
    /** the dsp module file under the engine's plugin folder */
    readonly module: string
    /** worker module files next to it, a device reaches them by index */
    readonly workers?: ReadonlyArray<string>
    /** standalone wasm modules its editor runs in workers (ui.wasmWorker) */
    readonly editorWorkers?: ReadonlyArray<string>
    /** the editor module of its controls area, else the generic controls */
    readonly editor?: string
    /** the script module extending its script facade, else the one from its schema */
    readonly script?: string
    /** the module upgrading its older boxes */
    readonly migrate?: string
    /** the file with the presets it brings along, read when the plugin loads */
    readonly presets?: string
    /** its editor's keys by id */
    readonly shortcuts?: Readonly<Record<string, PluginShortcut>>
    /** what a new device starts with, by field path */
    readonly create?: Readonly<Record<string, PluginCreateValue>>
    /** own boxes a new device starts with, in this order */
    readonly createBoxes?: ReadonlyArray<PluginCreateBox>
    /** what the studio hands its import module (a dropped soundfont) */
    readonly accepts?: ReadonlyArray<"soundfont">
    /** the module turning what it accepts into its boxes */
    readonly import?: string
    /** the copy of its device box from schema.json */
    readonly schema?: BoxSchema<PointerTypes>
    /** the copies of its other box types from schema.json */
    readonly boxes?: ReadonlyArray<BoxSchema<PointerTypes>>
}
