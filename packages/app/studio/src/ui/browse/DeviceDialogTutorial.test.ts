import {describe, expect, it, vi} from "vitest"
import {DefaultObservableValue, MutableObservableOption, Option, Terminator} from "@opendaw/lib-std"
import type {DeviceEntry} from "@/ui/browse/DeviceCatalog"

vi.mock("@/ui/browse/DeviceTags", () => ({DeviceTags: {accepts: () => true}}))

describe("DeviceDialogTutorial", () => {
    const element = {} as HTMLElement
    const setup = async () => {
        const {DeviceDialogTutorial} = await import("./DeviceDialogTutorial")
        const {TutorialTargets} = await import("@/tutorial/TutorialTargets")
        const lifecycle = new Terminator()
        const refreshed = {value: false}
        const available: Array<DeviceEntry> = []
        const applied = new MutableObservableOption<DeviceEntry>()
        DeviceDialogTutorial.offer(lifecycle, {
            dialog: {} as HTMLDialogElement, slot: {} as never, list: element, search: element, ok: element, cancel: element,
            ready: {value: true}, refreshed, available, visible: available, applied,
            toggles: element, tagList: element, filters: [], tagName: new DefaultObservableValue(""),
            searchText: new DefaultObservableValue(""), isVisible: () => true,
            elementOf: ({key}) => ({id: key}) as HTMLElement
        })
        return {lifecycle, refreshed, available, applied, browser: TutorialTargets.deviceBrowser.unwrap("offered")}
    }
    const entryOf = (kind: string, key: string, deviceKey: string, name: string) =>
        ({kind, key, deviceKey, name, tags: []}) as unknown as DeviceEntry

    it("says that a device is missing only once the list is fresh", async () => {
        const {lifecycle, refreshed, available, browser} = await setup()
        const place = () => browser.placeOf({key: "Wclap", plugin: {id: "org.tytel.helm", name: "Helm"}}).type
        expect(place()).toBe("loading")
        refreshed.value = true
        expect(place()).toBe("unknown")
        available.push(entryOf("wclap", "wclap:1:org.tytel.helm", "Wclap", "Helm"))
        expect(place()).toBe("visible")
        lifecycle.terminate()
    })

    it("finds the odPlug that replaced a WebCLAP, shared or installed, and the plugin with the id first", async () => {
        const {lifecycle, refreshed, available, applied, browser} = await setup()
        refreshed.value = true
        const item = {key: "Wclap", plugin: {id: "com.peterc.coopiano", name: "coopiano"}}
        const shared = entryOf("community-plugin", "community-plugin:1", "plugin:opendaw.coopiano", "Coopiano")
        const installed = entryOf("device", "device:plugin:opendaw.coopiano", "plugin:opendaw.coopiano", "Coopiano")
        available.push(entryOf("user-preset", "preset:user:1", "plugin:opendaw.coopiano", "Coopiano"),
            entryOf("device", "device:Nano", "Nano", "Coopiano"))
        expect(browser.placeOf(item).type).toBe("unknown")
        for (const entry of [shared, installed]) {
            available.push(entry)
            expect(browser.placeOf(item)).toEqual({type: "visible", element: {id: entry.key}})
            applied.wrap(entry)
            expect(browser.isPicked(item)).toBe(true)
            available.pop()
        }
        available.push(shared, entryOf("wclap", "wclap:1:com.peterc.coopiano", "Wclap", "coopiano"))
        expect(browser.placeOf(item)).toEqual({type: "visible", element: {id: "wclap:1:com.peterc.coopiano"}})
        expect(browser.placeOf({key: "Wclap", plugin: {id: "opendaw.coopiano", name: "Piano"}}))
            .toEqual({type: "visible", element: {id: "community-plugin:1"}})
        lifecycle.terminate()
    })

    it("takes openDAW's preset on the community, not one of the same name by somebody else", async () => {
        const {lifecycle, refreshed, available, applied, browser} = await setup()
        refreshed.value = true
        const item = {key: "Playfield", preset: "openDrum 808"}
        const presetBy = (handle: string): DeviceEntry => ({
            ...entryOf("community-preset", `preset:community:${handle}`, "Playfield", "openDrum 808"),
            preset: Option.wrap({authorUrl: `https://opendaw.community/@${handle}`})
        }) as unknown as DeviceEntry
        const [other, ours] = [presetBy("notopendaw"), presetBy("opendaw")]
        available.push(other)
        expect(browser.placeOf(item).type).toBe("unknown")
        available.push(ours)
        expect(browser.placeOf(item)).toEqual({type: "visible", element: {id: "preset:community:opendaw"}})
        applied.wrap(other)
        expect(browser.isPicked(item)).toBe(false)
        applied.wrap(ours)
        expect(browser.isPicked(item)).toBe(true)
        lifecycle.terminate()
    })
})
