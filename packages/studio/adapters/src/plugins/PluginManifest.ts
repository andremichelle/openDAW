import {BoxSchema, PointerTypes} from "@opendaw/lib-box"

// the facts the studio knows about a plugin before loading it (crates/stock-devices/*/plugin.json)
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
    readonly editor?: string // the editor module of its controls area, else the generic controls
    readonly script?: string // the script module extending its script facade, else the one from its schema
    readonly migrate?: string // the module upgrading its older boxes
    readonly schema?: BoxSchema<PointerTypes> // the copy of its device box from schema.json
    readonly boxes?: ReadonlyArray<BoxSchema<PointerTypes>> // the copies of its other box types from schema.json
}
