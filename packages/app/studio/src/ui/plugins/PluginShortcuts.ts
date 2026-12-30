import {isDefined, MutableObservableOption, Option, panic} from "@opendaw/lib-std"
import {Shortcut, ShortcutDefinitions, ShortcutValidator} from "@opendaw/lib-dom"
import {PluginCatalogue, PluginManifest, PluginShortcut} from "@opendaw/studio-adapters"

// a stock plugin's keys are listed under its key in lower case (Euclid's as "euclid"), an added plugin's under `plugin:<id>`
export namespace PluginShortcuts {
    export type Context = { readonly factory: ShortcutDefinitions, readonly workingDefinition: ShortcutDefinitions }

    type Added = { readonly shortcuts: Readonly<Record<string, PluginShortcut>>, readonly context: Context }

    const factoryOf = (shortcuts: Readonly<Record<string, PluginShortcut>>): ShortcutDefinitions =>
        Object.fromEntries(Object.entries(shortcuts)
            .map(([id, {code, ctrl, shift, alt, description}]) => [id, {shortcut: Shortcut.of(code, {ctrl, shift, alt}), description}]))

    const contextOf = (factory: ShortcutDefinitions): Context => ({factory, workingDefinition: ShortcutDefinitions.copy(factory)})

    const built: MutableObservableOption<Readonly<Record<string, Context>>> = new MutableObservableOption()
    const added: Map<string, Added> = new Map()

    const addedKey = (id: string): string => `plugin:${id}`

    const stockContexts = (): Readonly<Record<string, Context>> => {
        if (built.isEmpty()) {
            if (!PluginCatalogue.isInstalled()) {return panic("No plugin catalogue is served")}
            built.wrap(Object.fromEntries(PluginCatalogue.stock
                .flatMap(({key, shortcuts}) => isDefined(shortcuts)
                    ? [[key.toLowerCase(), contextOf(ShortcutValidator.validate(factoryOf(shortcuts)))]] : [])))
        }
        return built.unwrap("contexts")
    }

    // another version of the plugin keeps the keys the user rebound
    const addedContext = ({id, shortcuts}: PluginManifest): Option<Context> => {
        if (!isDefined(shortcuts)) {return Option.None}
        const known = Option.wrap(added.get(id))
        if (known.mapOr(entry => JSON.stringify(entry.shortcuts) === JSON.stringify(shortcuts), false)) {
            return known.map(({context}) => context)
        }
        const context = contextOf(factoryOf(shortcuts))
        known.ifSome(({context: {factory, workingDefinition}}) => Object.entries(workingDefinition)
            .filter(([key, {shortcut}]) => !shortcut.equals(factory[key].shortcut) && Object.hasOwn(context.workingDefinition, key))
            .forEach(([key, {shortcut}]) => context.workingDefinition[key].shortcut.overrideWith(shortcut)))
        added.set(id, {shortcuts, context})
        return Option.wrap(context)
    }

    // the shortcuts the stock and the added plugins declare, by the key they are listed under
    export const contexts = (): Readonly<Record<string, Context>> => ({
        ...stockContexts(),
        ...Object.fromEntries(PluginCatalogue.added.flatMap(manifest => addedContext(manifest)
            .mapOr((context): ReadonlyArray<[string, Context]> => [[addedKey(manifest.id), context]], [])))
    })

    // the name of the added plugin listed under `key`, none for every other context
    export const nameOf = (key: string): Option<string> =>
        Option.wrap(PluginCatalogue.added.find(({id}) => addedKey(id) === key)).map(({name}) => name)

    // an older version a project uses has the keys the user rebound for the newest one
    const olderContext = ({id, shortcuts}: PluginManifest): Option<Context> => {
        if (!isDefined(shortcuts)) {return Option.None}
        const context = contextOf(factoryOf(shortcuts))
        Option.wrap(PluginCatalogue.added.find(manifest => manifest.id === id)).flatMap(addedContext)
            .ifSome(({workingDefinition}) => Object.entries(workingDefinition)
                .filter(([key]) => Object.hasOwn(context.workingDefinition, key))
                .forEach(([key, {shortcut}]) => context.workingDefinition[key].shortcut.overrideWith(shortcut)))
        return Option.wrap(context)
    }

    // the working shortcuts of the plugin realizing `boxType`
    export const of = (boxType: string): Option<ShortcutDefinitions> => PluginCatalogue.byBoxType(boxType)
        .flatMap(manifest => PluginCatalogue.added.includes(manifest) ? addedContext(manifest)
            : isDefined(manifest.build) ? olderContext(manifest) : Option.wrap(stockContexts()[manifest.key.toLowerCase()]))
        .map(({workingDefinition}) => workingDefinition)
}
