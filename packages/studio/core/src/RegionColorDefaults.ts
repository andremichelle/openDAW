import {int, Option} from "@opendaw/lib-std"
import {AnyClipBoxAdapter, AnyRegionBoxAdapter, ColorCodes, TrackType} from "@opendaw/studio-adapters"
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

    export const set = (type: TrackType, hue: int): void =>
        keyOf(type).ifSome(key => {StudioPreferences.settings["region-colors"][key] = Math.round(hue)})

    export const remember = (adapters: ReadonlyArray<AnyRegionBoxAdapter | AnyClipBoxAdapter>, hue: int): void =>
        adapters.forEach(adapter => adapter.trackBoxAdapter.ifSome(track => set(track.type, hue)))

    export const reset = (): void => Types.forEach(type => set(type, ColorCodes.forTrackType(type)))
}
