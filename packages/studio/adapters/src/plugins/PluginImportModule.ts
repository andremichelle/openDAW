import type {Option, Procedure} from "@opendaw/lib-std"
import type {SoundfontBank} from "../soundfont/SoundfontBank"
import type {PluginEditorContext} from "./PluginEditorContext"

/** turns what the studio hands it into the plugin's boxes, found by what it `accepts` */
export interface PluginImport {
    /** a soundfont dropped or picked, resolves with what writes it into a device inside an edit, none when cancelled */
    soundfont?(services: PluginEditorContext.Services, bank: SoundfontBank.Bank, name: string,
               existing: boolean): Promise<Option<Procedure<PluginEditorContext>>>
}

export type PluginImportModule = { readonly default: PluginImport }

export namespace PluginImportModules {
    export const isModule = (value: unknown): value is PluginImportModule =>
        typeof Reflect.get(Object(value), "default") === "object"
}
