import {AssetLocation} from "@/ui/browse/AssetLocation"
import {int, Lifecycle, MutableObservableOption, MutableObservableValue, Option, Terminable} from "@opendaw/lib-std"
import {Address} from "@opendaw/lib-box"
import {ppqn} from "@opendaw/lib-dsp"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {TimelineRange} from "@opendaw/studio-core"
import {Rect} from "@/ui/tour/TourPlacement"
import {Snapping} from "@/ui/timeline/Snapping"
import {PitchPositioner} from "@/ui/timeline/editors/notes/pitch/PitchPositioner"
import {NoteEventOwnerReader} from "@/ui/timeline/editors/EventOwnerReader"
import {DeviceSlot} from "@/ui/browse/DeviceSlot"

// "id" is the CLAP id of a WebCLAP or the id of an odPlug
export type TutorialPlugin = { readonly id: string, readonly name: string }

// "script" is the id of a script on the community
export type DeviceBrowserItem = { readonly key: string, readonly preset?: string, readonly plugin?: TutorialPlugin, readonly script?: int }

export type DeviceBrowserPlace =
    | { readonly type: "visible", readonly element: HTMLElement }
    // the element that hides it
    | { readonly type: "hidden", readonly by: "toggle" | "tag" | "search", readonly element: HTMLElement }
    | { readonly type: "loading" }
    | { readonly type: "unknown" }

export type DeviceBrowserTarget = {
    readonly dialog: HTMLDialogElement
    readonly slot: DeviceSlot
    readonly list: HTMLElement
    readonly search: HTMLElement
    readonly ok: Element
    readonly cancel: Element
    // what can hide entries
    readonly filters: ReadonlyArray<MutableObservableValue<boolean>>
    readonly tagName: MutableObservableValue<string>
    readonly searchText: MutableObservableValue<string>
    placeOf(item: DeviceBrowserItem): DeviceBrowserPlace
    isPicked(item: DeviceBrowserItem): boolean
}

export type LanesTarget = {
    readonly element: HTMLElement
    rectOf(audioUnit: AudioUnitBox, position: ppqn, duration: ppqn): Option<Rect>
    headerOf(audioUnit: AudioUnitBox): Option<Rect>
    reveal(audioUnit: AudioUnitBox): void
    // the part of the screen that shows the tracks
    view(): Rect
}

export type NoteEditorTarget = {
    readonly canvas: HTMLElement
    readonly range: TimelineRange
    readonly snapping: Snapping
    readonly positioner: PitchPositioner
    readonly reader: NoteEventOwnerReader
}

export type TimelineTarget = { readonly canvas: HTMLElement, readonly range: TimelineRange }

export type DevicePanelTarget = {
    readonly element: HTMLElement
    // "audio" or "midi" with the id of the effect the button is behind, or "lead"
    insertSlot(key: string): Option<HTMLElement>
}

export type SampleBrowserTarget = {
    readonly list: HTMLElement
    readonly search: HTMLElement
    readonly location: MutableObservableValue<AssetLocation>
}

export type DeviceTarget = { readonly header: HTMLElement, readonly name: HTMLElement }

export namespace TutorialTargets {
    export const addInstrument = new MutableObservableOption<HTMLElement>()
    export const deviceBrowser = new MutableObservableOption<DeviceBrowserTarget>()
    export const lanes = new MutableObservableOption<LanesTarget>()
    export const noteEditor = new MutableObservableOption<NoteEditorTarget>()
    export const timelineSnap = new MutableObservableOption<HTMLElement>()
    export const editorSnap = new MutableObservableOption<HTMLElement>()
    export const tempo = new MutableObservableOption<HTMLElement>()
    export const key = new MutableObservableOption<HTMLElement>()
    export const play = new MutableObservableOption<HTMLElement>()
    export const loopButton = new MutableObservableOption<HTMLElement>()
    export const loopArea = new MutableObservableOption<TimelineTarget>()
    export const devicePanel = new MutableObservableOption<DevicePanelTarget>()

    export const chordTrack = new MutableObservableOption<HTMLElement>()
    export const sampleBrowser = new MutableObservableOption<SampleBrowserTarget>()

    const samples = new Map<string, HTMLElement>()
    const controls = new Map<string, HTMLElement>()
    const devices = new Map<string, DeviceTarget>()
    const presetMenus = new Map<string, HTMLElement>()
    const windowPresetMenus = new Map<string, HTMLElement>()

    export const offerControl = (lifecycle: Lifecycle, parameter: Address, element: HTMLElement): void =>
        register(lifecycle, controls, parameter.toString(), element)

    export const controlOf = (parameter: Address): Option<HTMLElement> => Option.wrap(controls.get(parameter.toString()))

    export const offerSample = (lifecycle: Lifecycle, uuid: string, element: HTMLElement): HTMLElement => {
        register(lifecycle, samples, uuid, element)
        return element
    }

    export const sampleOf = (uuid: string): Option<HTMLElement> => Option.wrap(samples.get(uuid))

    export const offerDevice = (lifecycle: Lifecycle, device: Address, target: DeviceTarget): void =>
        register(lifecycle, devices, device.toString(), target)

    export const deviceOf = (device: Address): Option<DeviceTarget> => Option.wrap(devices.get(device.toString()))

    export const offerPresetMenu = (lifecycle: Lifecycle, device: Address, element: HTMLElement): void =>
        register(lifecycle, presetMenus, device.toString(), element)

    export const presetMenuOf = (device: Address): Option<HTMLElement> => Option.wrap(presetMenus.get(device.toString()))

    // in the title bar of the plugin's window, while that is open
    export const offerWindowPresetMenu = (lifecycle: Lifecycle, device: Address, element: HTMLElement): void =>
        register(lifecycle, windowPresetMenus, device.toString(), element)

    export const windowPresetMenuOf = (device: Address): Option<HTMLElement> => Option.wrap(windowPresetMenus.get(device.toString()))

    const register = <T>(lifecycle: Lifecycle, map: Map<string, T>, key: string, target: T): void => {
        map.set(key, target)
        lifecycle.own(Terminable.create(() => {if (map.get(key) === target) {map.delete(key)}}))
    }

    export const offer = <T>(lifecycle: Lifecycle, slot: MutableObservableOption<T>, target: T): void => {
        slot.wrap(target)
        lifecycle.own(Terminable.create(() => {if (slot.contains(target)) {slot.clear()}}))
    }
}
