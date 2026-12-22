import {Lifecycle, MutableObservableOption, Option, Terminable} from "@opendaw/lib-std"
import {ppqn} from "@opendaw/lib-dsp"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {InstrumentFactories} from "@opendaw/studio-adapters"
import {TimelineRange} from "@opendaw/studio-core"
import {Rect} from "@/ui/tour/TourPlacement"
import {Snapping} from "@/ui/timeline/Snapping"
import {PitchPositioner} from "@/ui/timeline/editors/notes/pitch/PitchPositioner"
import {NoteEventOwnerReader} from "@/ui/timeline/editors/EventOwnerReader"

export type DeviceBrowserTarget = {
    readonly dialog: HTMLDialogElement
    readonly search: HTMLElement
    readonly footer: HTMLElement
    entryOf(instrument: InstrumentFactories.Keys): Option<HTMLElement>
    isPicked(instrument: InstrumentFactories.Keys): boolean
}

export type LanesTarget = {
    readonly element: HTMLElement
    rectOf(audioUnit: AudioUnitBox, position: ppqn, duration: ppqn): Option<Rect>
}

export type NoteEditorTarget = {
    readonly canvas: HTMLElement
    readonly range: TimelineRange
    readonly snapping: Snapping
    readonly positioner: PitchPositioner
    readonly reader: NoteEventOwnerReader
}

export namespace TutorialTargets {
    export const addInstrument = new MutableObservableOption<HTMLElement>()
    export const deviceBrowser = new MutableObservableOption<DeviceBrowserTarget>()
    export const lanes = new MutableObservableOption<LanesTarget>()
    export const noteEditor = new MutableObservableOption<NoteEditorTarget>()
    export const editorSnap = new MutableObservableOption<HTMLElement>()
    export const play = new MutableObservableOption<HTMLElement>()

    export const offer = <T>(lifecycle: Lifecycle, slot: MutableObservableOption<T>, target: T): void => {
        slot.wrap(target)
        lifecycle.own(Terminable.create(() => {if (slot.contains(target)) {slot.clear()}}))
    }
}
