import {Func, int, isDefined, Optional, Provider} from "@opendaw/lib-std"
import {PluginEditorContext} from "@opendaw/studio-adapters"
import {MenuItem} from "@opendaw/studio-core"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {FrameProtocol} from "@opendaw/plugin-frame"

// A plugin's menus are plain entries (PluginEditorContext.MenuEntry), the studio turns them into its menu items
export namespace PluginEditorMenus {
    // `shortcutOf` shows a plugin shortcut by its id
    export const itemOf = (entry: PluginEditorContext.MenuEntry,
                           shortcutOf: Func<string, Optional<ReadonlyArray<string>>>): MenuItem => {
        const {label, checked, selectable, separatorBefore, shortcut, icon, children, action, header} = entry
        if (isDefined(header)) {return MenuItem.header({label, icon: IconSymbol.fromName(header.icon), color: Colors[header.color]})}
        const item = MenuItem.default({
            label, checked, selectable, separatorBefore, shortcut: isDefined(shortcut) ? shortcutOf(shortcut) : undefined,
            icon: isDefined(icon) ? IconSymbol.fromName(icon) : undefined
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

    // studio entries sent to a frame, an entry with an action is marked, the frame answers with its index path
    export const dataOf = (entries: ReadonlyArray<PluginEditorContext.MenuEntry>, depth: int = 0): ReadonlyArray<FrameProtocol.MenuData> =>
        entries.map(({label, checked, selectable, separatorBefore, icon, children, action}) => ({
            label, checked, selectable, separatorBefore, icon,
            children: isDefined(children) && depth < 8 ? dataOf(children(), depth + 1) : undefined,
            action: isDefined(action) ? 0 : undefined
        }))

    // runs the action of the entry at the index path `choice` a frame sent
    export const pick = (entries: ReadonlyArray<PluginEditorContext.MenuEntry>, choice: unknown): void => {
        if (!Array.isArray(choice) || choice.length === 0 || choice.length > 8) {return}
        const visit = (list: ReadonlyArray<PluginEditorContext.MenuEntry>, depth: int): void => {
            const found = list.at(Number(choice[depth]))
            if (!isDefined(found)) {return}
            if (depth === choice.length - 1) {return found.action?.()}
            if (isDefined(found.children)) {visit(found.children(), depth + 1)}
        }
        visit(entries, 0)
    }
}
