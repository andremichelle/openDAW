import {asDefined, Editing, Lifecycle} from "@opendaw/lib-std"
import {createElement, JsxValue} from "@opendaw/lib-jsx"
import {attachParameterContextMenu} from "@/ui/menu/automation.ts"
import {AudioUnitTracks, AutomatableParameterFieldAdapter} from "@opendaw/studio-adapters"
import {ControlSourceIndicator} from "@opendaw/plugin-ui"
import {MIDILearning} from "@opendaw/studio-core"
import {MapTarget} from "@/ui/midi-mapping/MapTarget"

/// The control-source ring every automatable control shows: it follows the control's own bounds and lights
/// up per source (automation, midi, modulation, external).
export const installControlSourceIndicator = (lifecycle: Lifecycle,
                                              midiLearning: MIDILearning,
                                              parameter: AutomatableParameterFieldAdapter,
                                              host: HTMLElement,
                                              target: Element,
                                              offset: number = 0): void => {
    const indicator = ControlSourceIndicator.install(lifecycle, parameter, midiLearning.mapMode, host, target, offset)
    lifecycle.own(MapTarget.frame(midiLearning, parameter.field, indicator))
}

type Construct = {
    lifecycle: Lifecycle
    editing: Editing
    midiLearning: MIDILearning
    tracks: AudioUnitTracks
    parameter: AutomatableParameterFieldAdapter
    disableAutomation?: boolean
    offset?: number
}

export const AutomationControl = (
    {
        lifecycle,
        editing,
        midiLearning,
        tracks,
        parameter,
        disableAutomation,
        offset
    }: Construct, children: JsxValue) => {
    const indicatorOffset = offset ?? 0
    const element: HTMLElement = (<div className={ControlSourceIndicator.className}>{children}</div>)
    const target = asDefined(element.firstElementChild, "firstElementChild not defined")
    installControlSourceIndicator(lifecycle, midiLearning, parameter, element, target, indicatorOffset)
    lifecycle.own(attachParameterContextMenu(editing, midiLearning, tracks, parameter, target, disableAutomation))
    return element
}
