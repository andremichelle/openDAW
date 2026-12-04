import type {Option, Procedure} from "@opendaw/lib-std"
import type {SoundfontBank} from "../soundfont/SoundfontBank"
import type {PluginEditorContext} from "./PluginEditorContext"

// A plugin's import module (plugin.json `import`): turns what the studio hands it into the plugin's boxes. The studio
// finds the plugin by what it `accepts`.
export interface PluginImport {
    // a soundfont dropped or picked: chooses what to import and stores its samples once, resolves with what writes it
    // into a device inside an edit (every device it goes into), none when cancelled; `existing` when it replaces what
    // a device holds
    soundfont?(services: PluginEditorContext.Services, bank: SoundfontBank.Bank, name: string,
               existing: boolean): Promise<Option<Procedure<PluginEditorContext>>>
}

export type PluginImportModule = { readonly default: PluginImport }

export namespace PluginImportModules {
    export const isModule = (value: unknown): value is PluginImportModule =>
        typeof Reflect.get(Object(value), "default") === "object"
}
