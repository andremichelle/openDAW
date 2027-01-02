import {Func, isDefined, Lifecycle, ObservableOption, Predicate} from "@opendaw/lib-std"
import {DeviceEntry} from "@/ui/browse/DeviceCatalog"
import {DeviceTags} from "@/ui/browse/DeviceTags"
import {PluginDeviceKey} from "@opendaw/studio-adapters"
import {DeviceBrowserItem, DeviceBrowserTarget, TutorialPlugin, TutorialTargets} from "@/tutorial/TutorialTargets"

export namespace DeviceDialogTutorial {
    type Construct = Omit<DeviceBrowserTarget, "placeOf" | "isPicked"> & {
        readonly ready: { readonly value: boolean }
        // until then the list is the one of the last opening
        readonly refreshed: { readonly value: boolean }
        readonly available: ReadonlyArray<DeviceEntry>
        readonly visible: ReadonlyArray<DeviceEntry>
        readonly applied: ObservableOption<DeviceEntry>
        readonly toggles: HTMLElement
        readonly tagList: HTMLElement
        readonly isVisible: Predicate<DeviceEntry>
        readonly elementOf: Func<DeviceEntry, HTMLElement>
    }

    // shared on the community or installed already, not a preset for it
    const isOdplug = ({kind, deviceKey}: DeviceEntry): boolean =>
        (kind === "community-plugin" || kind === "device") && PluginDeviceKey.is(deviceKey)

    const isPlugin = (entry: DeviceEntry, {id}: TutorialPlugin): boolean => isOdplug(entry)
        ? entry.deviceKey === PluginDeviceKey.of(id)
        : entry.kind === "wclap" && entry.key.endsWith(`:${id}`)

    // the odPlug that took the place of a WebCLAP has the same name
    const isNamesake = (entry: DeviceEntry, {name}: TutorialPlugin): boolean =>
        isOdplug(entry) && entry.name.toLowerCase() === name.toLowerCase()

    // a member's preset may have the same name
    const isOpendawPreset = ({kind, preset}: DeviceEntry): boolean => kind === "community-preset"
        && preset.mapOr(({authorUrl}) => isDefined(authorUrl) && authorUrl.endsWith("/@opendaw"), false)

    const isItem = (entry: DeviceEntry, {key, preset, plugin, script}: DeviceBrowserItem): boolean => {
        if (isDefined(plugin)) {return isPlugin(entry, plugin) || isNamesake(entry, plugin)}
        if (entry.deviceKey !== key) {return false}
        if (isDefined(script)) {return entry.key === `community-script:${script}`}
        return isDefined(preset) ? isOpendawPreset(entry) && entry.name === preset : entry.kind === "device"
    }

    export const offer = (lifecycle: Lifecycle, {
        dialog, slot, list, search, ok, cancel, ready, refreshed, available, visible, applied, toggles, tagList, filters, tagName,
        searchText, isVisible, elementOf
    }: Construct): void => TutorialTargets.offer(lifecycle, TutorialTargets.deviceBrowser, {
        dialog, slot, list, search, ok, cancel, filters, tagName, searchText,
        placeOf: item => {
            if (!ready.value) {return {type: "loading"}}
            const {plugin} = item
            const entry = (isDefined(plugin) ? available.find(other => isPlugin(other, plugin)) : undefined)
                ?? available.find(other => isItem(other, item))
            if (!isDefined(entry)) {return {type: refreshed.value ? "unknown" : "loading"}}
            if (visible.includes(entry)) {return {type: "visible", element: elementOf(entry)}}
            if (!isVisible(entry)) {return {type: "hidden", by: "toggle", element: toggles}}
            return DeviceTags.accepts(tagName.getValue(), entry.tags)
                ? {type: "hidden", by: "search", element: search}
                : {type: "hidden", by: "tag", element: tagList}
        },
        isPicked: item => applied.mapOr(entry => isItem(entry, item), false)
    })
}
