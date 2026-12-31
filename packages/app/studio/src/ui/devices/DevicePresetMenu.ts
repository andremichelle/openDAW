import {DeviceSchemaBox} from "@opendaw/lib-box"
import {MenuItem, PluginPresetFiles, PresetCategory, PresetSource} from "@opendaw/studio-core"
import {DeviceBoxAdapter} from "@opendaw/studio-adapters"
import {Color} from "@opendaw/lib-std"
import {IconSymbol} from "@opendaw/studio-enums"
import {StudioService} from "@/service/StudioService"
import {PluginPresetMenu} from "@/ui/devices/PluginPresetMenu"
import {PluginPresetChoice} from "@/ui/plugins/PluginPresetChoice"

export namespace DevicePresetMenu {
    export type Construct = {
        readonly service: StudioService
        readonly adapter: DeviceBoxAdapter
        readonly category: PresetCategory
        readonly deviceKey: string
        readonly color: Color
    }

    const iconOf = (source: PresetSource): IconSymbol => source === "user" ? IconSymbol.UserFolder
        : source === "community" ? IconSymbol.CommunityFolder : IconSymbol.CloudFolder

    // the user's and the shared presets, a separator between the sources, then those the plugin brings along
    export const populate = (parent: MenuItem, {service, adapter, category, deviceKey, color}: Construct): void => {
        const {project, presets: presetService} = service
        const {box} = adapter
        const presets = presetService.presetsFor(category, deviceKey)
        const pluginPresets = PluginPresetFiles.of(box.name)
        if (presets.length === 0 && pluginPresets.isEmpty()) {
            parent.addMenuItem(MenuItem.default({label: "No presets available", selectable: false}))
            return
        }
        parent.addMenuItem(MenuItem.header({label: "Presets", icon: IconSymbol.Folder, color}))
        presets.forEach((entry, index) => parent.addMenuItem(MenuItem.default({
            label: entry.name, icon: iconOf(entry.source), separatorBefore: index > 0 && presets[index - 1].source !== entry.source
        }).setTriggerProcedure(() => presetService.applyPresetTo(adapter, entry).catch(console.warn))))
        if (box instanceof DeviceSchemaBox) {
            pluginPresets.ifSome(file => PluginPresetMenu.populate(parent, file, presets.length > 0,
                preset => PluginPresetChoice.apply({project, presets: presetService, adapter, box}, file, preset)))
        }
    }
}
