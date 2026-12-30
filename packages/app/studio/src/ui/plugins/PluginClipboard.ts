import {PluginBoxNames} from "@opendaw/studio-adapters"

// A plugin's clipboard types carry its device box type, the versions of a plugin read and write each other's entries
export namespace PluginClipboard {
    export const MAX_BYTES = 1 << 20

    export const typeOf = (boxType: string, type: string): string => `plugin:${PluginBoxNames.plainOf(boxType)}:${type.slice(0, 256)}`
}
