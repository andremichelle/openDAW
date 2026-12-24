import {asInstanceOf} from "@opendaw/lib-std"
import {AudioBusBox, AudioUnitBox, TrackBox} from "@opendaw/studio-boxes"
import {AudioUnitGroups, ViewStates} from "@opendaw/studio-adapters"
import {StudioPreferences} from "./StudioPreferences"

export namespace TrackHeightDefaults {
    export const get = (): number => StudioPreferences.settings.timeline["default-track-height"]
    export const remember = (height: number): void => {
        StudioPreferences.settings.timeline["default-track-height"] = Math.round(height)
    }
    export const apply = <T extends AudioUnitBox | TrackBox>(viewStates: ViewStates, target: T): T => {
        viewStates.height(target).setValue(get())
        return target
    }
    export const applyUnit = (viewStates: ViewStates, unit: AudioUnitBox): void => {
        if (AudioUnitGroups.isGroup(unit)) {apply(viewStates, unit)}
        unit.tracks.pointerHub.incoming().forEach(({box}) => apply(viewStates, asInstanceOf(box, TrackBox)))
    }
    export const applyBus = (viewStates: ViewStates, bus: AudioBusBox): AudioUnitBox =>
        apply(viewStates, asInstanceOf(bus.output.targetVertex.unwrap("bus output").box, AudioUnitBox))
}
