import {Func, isDefined, Lifecycle, ObservableOption, Predicate} from "@opendaw/lib-std"
import {DeviceEntry} from "@/ui/browse/DeviceCatalog"
import {DeviceTags} from "@/ui/browse/DeviceTags"
import {DeviceBrowserItem, DeviceBrowserTarget, TutorialTargets} from "@/tutorial/TutorialTargets"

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

    const isItem = (entry: DeviceEntry, {key, preset, plugin, script}: DeviceBrowserItem): boolean => {
        if (entry.deviceKey !== key) {return false}
        if (isDefined(plugin)) {return entry.kind === "wclap" && entry.key.endsWith(`:${plugin}`)}
        if (isDefined(script)) {return entry.key === `community-script:${script}`}
        return isDefined(preset) ? entry.kind === "stock-preset" && entry.name === preset : entry.kind === "device"
    }

    export const offer = (lifecycle: Lifecycle, {
        dialog, slot, list, search, ok, cancel, ready, refreshed, available, visible, applied, toggles, tagList, filters, tagName,
        searchText, isVisible, elementOf
    }: Construct): void => TutorialTargets.offer(lifecycle, TutorialTargets.deviceBrowser, {
        dialog, slot, list, search, ok, cancel, filters, tagName, searchText,
        placeOf: item => {
            if (!ready.value) {return {type: "loading"}}
            const entry = available.find(other => isItem(other, item))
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
