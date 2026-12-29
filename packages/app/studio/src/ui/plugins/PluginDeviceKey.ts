import {Predicate} from "@opendaw/lib-std"

// the device browser's key of an added plugin, apart from every stock key
export namespace PluginDeviceKey {
    const Prefix = "plugin:"

    export const of = (id: string): string => `${Prefix}${id}`

    export const is: Predicate<string> = key => key.startsWith(Prefix)
}
