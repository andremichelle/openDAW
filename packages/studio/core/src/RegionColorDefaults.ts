import {int, isInstanceOf, Option} from "@opendaw/lib-std"
import {BoxGraph} from "@opendaw/lib-box"
import {AnyClipBoxAdapter, AnyRegionBoxAdapter, ColorCodes, TrackType} from "@opendaw/studio-adapters"
import {TrackBox} from "@opendaw/studio-boxes"
import {StudioSettings} from "./StudioSettings"
import {StudioPreferences} from "./StudioPreferences"

export namespace RegionColorDefaults {
    type Key = keyof StudioSettings["region-colors"]

    const keyOf = (type: TrackType): Option<Key> => {
        switch (type) {
            case TrackType.Audio:
                return Option.wrap("audio")
            case TrackType.Notes:
                return Option.wrap("notes")
            case TrackType.Value:
                return Option.wrap("automation")
            default:
                return Option.None
        }
    }

    export const Types: ReadonlyArray<TrackType> = [TrackType.Audio, TrackType.Notes, TrackType.Value]

    export const forTrackType = (type: TrackType): int =>
        keyOf(type).mapOr(key => StudioPreferences.settings["region-colors"][key], () => ColorCodes.forTrackType(type))

    export const forTrack = (trackBox: TrackBox): int => {
        const hue = trackBox.regionHue.getValue()
        return hue >= 0 ? hue : forTrackType(trackBox.type.getValue())
    }

    export const set = (type: TrackType, hue: int): void =>
        keyOf(type).ifSome(key => {StudioPreferences.settings["region-colors"][key] = hue})

    export const remember = (adapters: ReadonlyArray<AnyRegionBoxAdapter | AnyClipBoxAdapter>, hue: int): void =>
        adapters.forEach(adapter => adapter.trackBoxAdapter.ifSome(track => {
            set(track.type, hue)
            track.box.regionHue.setValue(hue)
        }))

    export const reset = (): void => Types.forEach(type => set(type, ColorCodes.forTrackType(type)))

    export const clearTracks = (boxGraph: BoxGraph, type: TrackType): void => boxGraph.boxes().forEach(box => {
        if (isInstanceOf(box, TrackBox) && box.type.getValue() === type) {box.regionHue.setValue(-1)}
    })
}
