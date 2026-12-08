import {isDefined, MutableObservableOption, Option, panic} from "@opendaw/lib-std"
import {Shortcut, ShortcutDefinitions, ShortcutValidator} from "@opendaw/lib-dom"
import {PluginCatalogue, PluginShortcut} from "@opendaw/studio-adapters"

// keys are listed under the plugin's key in lower case (Euclid's as "euclid", where its rebound keys were stored)
export namespace PluginShortcuts {
    export type Context = { readonly factory: ShortcutDefinitions, readonly workingDefinition: ShortcutDefinitions }

    const contextOf = (shortcuts: Readonly<Record<string, PluginShortcut>>): Context => {
        const factory = ShortcutValidator.validate(Object.fromEntries(Object.entries(shortcuts)
            .map(([id, {code, ctrl, shift, alt, description}]) => [id, {shortcut: Shortcut.of(code, {ctrl, shift, alt}), description}])))
        return {factory, workingDefinition: ShortcutDefinitions.copy(factory)}
    }

    const built: MutableObservableOption<Readonly<Record<string, Context>>> = new MutableObservableOption()

    // the shortcuts the served catalogue's plugins declare, by plugin key in lower case, built once it is served
    export const contexts = (): Readonly<Record<string, Context>> => {
        if (built.isEmpty()) {
            if (!PluginCatalogue.isInstalled()) {return panic("No plugin catalogue is served")}
            built.wrap(Object.fromEntries(PluginCatalogue.stock
                .flatMap(({key, shortcuts}) => isDefined(shortcuts) ? [[key.toLowerCase(), contextOf(shortcuts)]] : [])))
        }
        return built.unwrap("contexts")
    }

    // the working shortcuts of the plugin realizing `boxType`
    export const of = (boxType: string): Option<ShortcutDefinitions> => PluginCatalogue.byBoxType(boxType)
        .flatMap(({key}) => Option.wrap(contexts()[key.toLowerCase()]))
        .map(({workingDefinition}) => workingDefinition)
}
