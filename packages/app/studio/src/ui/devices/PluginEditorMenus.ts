import {Func, isDefined, Optional, Provider} from "@opendaw/lib-std"
import {PluginEditorContext} from "@opendaw/studio-adapters"
import {MenuItem} from "@opendaw/studio-core"
import {Colors, IconSymbol} from "@opendaw/studio-enums"

// A plugin's menus are plain entries (PluginEditorContext.MenuEntry), the studio turns them into its menu items
export namespace PluginEditorMenus {
    // `shortcutOf` shows a plugin shortcut by its id
    export const itemOf = (entry: PluginEditorContext.MenuEntry,
                           shortcutOf: Func<string, Optional<ReadonlyArray<string>>>): MenuItem => {
        const {label, checked, selectable, separatorBefore, shortcut, children, action, header} = entry
        if (isDefined(header)) {return MenuItem.header({label, icon: IconSymbol.fromName(header.icon), color: Colors[header.color]})}
        const item = MenuItem.default({
            label, checked, selectable, separatorBefore, shortcut: isDefined(shortcut) ? shortcutOf(shortcut) : undefined
        })
        if (isDefined(children)) {
            item.setRuntimeChildrenProcedure(parent => children().forEach(child => parent.addMenuItem(itemOf(child, shortcutOf))))
        }
        if (isDefined(action)) {item.setTriggerProcedure(action)}
        return item
    }

    export const rootOf = (entries: Provider<ReadonlyArray<PluginEditorContext.MenuEntry>>,
                           shortcutOf: Func<string, Optional<ReadonlyArray<string>>>): MenuItem =>
        MenuItem.root().setRuntimeChildrenProcedure(parent => entries().forEach(entry => parent.addMenuItem(itemOf(entry, shortcutOf))))
}
