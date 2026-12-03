import {PluginManifest} from "@opendaw/studio-adapters"

// A plugin the studio can run, from its unpacked files or from its .odplug: every file it names is fetched from `url`.
export interface PluginPackage {
    readonly manifest: PluginManifest
    readonly source: "unpacked" | "packed"
    url(file: string): string
}
