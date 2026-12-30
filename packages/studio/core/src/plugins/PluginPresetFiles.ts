import {isDefined, Option, panic} from "@opendaw/lib-std"
import {PluginManifests, PluginPresetFile, PluginPresets} from "@opendaw/studio-adapters"
import {PluginPackage} from "./PluginPackage"
import {PluginPackages} from "./PluginPackages"

// the presets the plugins bring along, in memory once the plugin is loaded
export namespace PluginPresetFiles {
    const files: Map<string, PluginPresetFile> = new Map()

    // a step of the PluginLoader; a plugin whose presets cannot be read still loads, without them
    export const read = async ({manifest, url}: PluginPackage): Promise<void> => {
        const {presets} = manifest
        const id = PluginManifests.keyOf(manifest)
        files.delete(id)
        if (!isDefined(presets)) {return}
        try {
            const response = await fetch(url(presets))
            files.set(id, response.ok ? PluginPresets.parse(await response.json()) : panic(`${presets}: ${response.status}`))
        } catch (reason) {
            console.warn(`The presets of '${id}' cannot be read`, reason)
        }
    }

    export const of = (boxType: string): Option<PluginPresetFile> =>
        PluginPackages.byBoxType(boxType).flatMap(({manifest}) => Option.wrap(files.get(PluginManifests.keyOf(manifest))))
}
