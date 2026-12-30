import {Option, Predicate} from "@opendaw/lib-std"
import {Box} from "@opendaw/lib-box"
import {PluginCatalogue} from "./PluginCatalogue"
import {PluginManifest} from "./PluginManifest"
import {PluginBoxNames} from "./PluginBoxNames"

// the key of an added plugin in the device browser and in presets, apart from every stock key
export namespace PluginDeviceKey {
    const Prefix = "plugin:"

    export type Key = `${typeof Prefix}${string}`

    export const of = (id: string): Key => `${Prefix}${id}`

    export const is: Predicate<string> = key => key.startsWith(Prefix)

    // an added plugin's device box of any version, none for a stock device
    export const ofBox = ({name}: Box): Option<Key> =>
        Option.wrap(PluginCatalogue.added.find(({boxType}) => PluginBoxNames.plainOf(boxType) === PluginBoxNames.plainOf(name))
            ?? PluginCatalogue.byBoxType(name).unwrapOrUndefined()).flatMap(manifest =>
            PluginCatalogue.stock.includes(manifest) ? Option.None : Option.wrap(of(manifest.id)))

    export const manifestOf = (key: string): Option<PluginManifest> =>
        is(key) ? PluginCatalogue.byId(key.slice(Prefix.length)) : Option.None

    // a device as the user knows it: the plugin's name, a stock key is one already
    export const nameOf = (key: string): string => manifestOf(key).mapOr(({name}) => name, key)
}
