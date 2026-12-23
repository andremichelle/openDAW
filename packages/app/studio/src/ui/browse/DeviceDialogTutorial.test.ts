import {describe, expect, it, vi} from "vitest"
import {DefaultObservableValue, MutableObservableOption, Terminator} from "@opendaw/lib-std"
import type {DeviceEntry} from "@/ui/browse/DeviceCatalog"

vi.mock("@/ui/browse/DeviceTags", () => ({DeviceTags: {accepts: () => true}}))

describe("DeviceDialogTutorial", () => {
    it("says that a device is missing only once the list is fresh", async () => {
        const {DeviceDialogTutorial} = await import("./DeviceDialogTutorial")
        const {TutorialTargets} = await import("@/tutorial/TutorialTargets")
        const lifecycle = new Terminator()
        const refreshed = {value: false}
        const element = {} as HTMLElement
        const helm = {key: "wclap:org.tytel.helm", deviceKey: "wclap", kind: "wclap", tags: []} as unknown as DeviceEntry
        const available: Array<DeviceEntry> = []
        DeviceDialogTutorial.offer(lifecycle, {
            dialog: {} as HTMLDialogElement, slot: {} as never, list: element, search: element, ok: element, cancel: element,
            ready: {value: true}, refreshed, available, visible: available, applied: new MutableObservableOption<DeviceEntry>(),
            toggles: element, tagList: element, filters: [], tagName: new DefaultObservableValue(""),
            searchText: new DefaultObservableValue(""), isVisible: () => true, elementOf: () => element
        })
        const place = () => TutorialTargets.deviceBrowser.unwrap("offered").placeOf({key: "wclap", plugin: "org.tytel.helm"}).type
        expect(place()).toBe("loading")
        refreshed.value = true
        expect(place()).toBe("unknown")
        available.push(helm)
        expect(place()).toBe("visible")
        lifecycle.terminate()
    })
})
