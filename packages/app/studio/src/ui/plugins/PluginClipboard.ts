// A plugin's clipboard types carry its device box type, a plugin reads and writes only entries of its own kind
export namespace PluginClipboard {
    export const MAX_BYTES = 1 << 20

    export const typeOf = (boxType: string, type: string): string => `plugin:${boxType}:${type.slice(0, 256)}`
}
