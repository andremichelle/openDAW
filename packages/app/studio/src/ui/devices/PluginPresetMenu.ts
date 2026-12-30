import {MenuItem} from "@opendaw/studio-core"
import {PluginPreset, PluginPresetFile, PluginPresets} from "@opendaw/studio-adapters"
import {IconSymbol} from "@opendaw/studio-enums"
import {Procedure} from "@opendaw/lib-std"

export namespace PluginPresetMenu {
    // the presets a plugin brings along: a submenu per group, then those without one
    export const populate = (parent: MenuItem, file: PluginPresetFile, separatorBefore: boolean, apply: Procedure<PluginPreset>): void => {
        const add = (menu: MenuItem, preset: PluginPreset, separator: boolean = false): void => {
            menu.addMenuItem(MenuItem.default({label: preset.name, separatorBefore: separator}).setTriggerProcedure(() => apply(preset)))
        }
        const groups = PluginPresets.groups(file)
        groups.forEach(({name, presets}, index) => parent.addMenuItem(
            MenuItem.default({label: name, icon: IconSymbol.Folder, separatorBefore: separatorBefore && index === 0})
                .setRuntimeChildrenProcedure(menu => presets.forEach(preset => add(menu, preset)))))
        PluginPresets.ungrouped(file).forEach((preset, index) =>
            add(parent, preset, index === 0 && (separatorBefore || groups.length > 0)))
    }
}
