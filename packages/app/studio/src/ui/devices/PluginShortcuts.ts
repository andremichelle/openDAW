import {isDefined, Option} from "@opendaw/lib-std"
import {Shortcut, ShortcutDefinitions, ShortcutValidator} from "@opendaw/lib-dom"
import {PluginCatalogue, PluginShortcut} from "@opendaw/studio-adapters"

// The keys of the plugins' editors, declared in their plugin.json: listed with the studio's shortcuts under the plugin's
// key in lower case (Euclid's as "euclid", where its rebound keys were stored before), so they can be rebound
export namespace PluginShortcuts {
    export type Context = { readonly factory: ShortcutDefinitions, readonly workingDefinition: ShortcutDefinitions }

    const contextOf = (shortcuts: Readonly<Record<string, PluginShortcut>>): Context => {
        const factory = ShortcutValidator.validate(Object.fromEntries(Object.entries(shortcuts)
            .map(([id, {code, ctrl, shift, alt, description}]) => [id, {shortcut: Shortcut.of(code, {ctrl, shift, alt}), description}])))
        return {factory, workingDefinition: ShortcutDefinitions.copy(factory)}
    }

    export const Contexts: Readonly<Record<string, Context>> = Object.fromEntries(PluginCatalogue.stock
        .flatMap(({key, shortcuts}) => isDefined(shortcuts) ? [[key.toLowerCase(), contextOf(shortcuts)]] : []))

    // the working shortcuts of the plugin realizing `boxType`
    export const of = (boxType: string): Option<ShortcutDefinitions> => PluginCatalogue.byBoxType(boxType)
        .flatMap(({key}) => Option.wrap(Contexts[key.toLowerCase()]))
        .map(({workingDefinition}) => workingDefinition)
}
