import {isDefined, Option} from "@opendaw/lib-std"
import {ppqn} from "@opendaw/lib-dsp"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {TrackType} from "@opendaw/studio-adapters"
import {TimelineRange} from "@opendaw/studio-core"
import {intersectRect, Rect} from "@/ui/tour/TourPlacement"
import {TracksManager} from "./TracksManager"
import {TrackContext} from "./TrackContext"

export namespace LaneRect {
    export const headerOf = (scrollContainer: HTMLElement, manager: TracksManager, audioUnit: AudioUnitBox): Option<Rect> => {
        const {top, height: visibleHeight} = scrollContainer.getBoundingClientRect()
        return trackOf(manager, audioUnit).flatMap(({element}) => Option.wrap(element.firstElementChild)).flatMap(header => {
            const {x, y, width, height} = header.getBoundingClientRect()
            return intersectRect({x, y, width, height}, {x, y: top, width, height: visibleHeight})
        })
    }

    export const trackOf = (manager: TracksManager, audioUnit: AudioUnitBox): Option<TrackContext> =>
        noteTrackOf(manager, audioUnit).match({
            none: () => Option.wrap(manager.tracks().find(({audioUnitBoxAdapter}) =>
                audioUnitBoxAdapter.mapOr(({box}) => box === audioUnit, false))),
            some: track => Option.wrap(track)
        })

    const noteTrackOf = (manager: TracksManager, audioUnit: AudioUnitBox): Option<TrackContext> =>
        Option.wrap(manager.tracks().find(({trackBoxAdapter, audioUnitBoxAdapter}) =>
            trackBoxAdapter.type === TrackType.Notes && audioUnitBoxAdapter.mapOr(({box}) => box === audioUnit, false)))

    // the visible part of a time span on the first note lane of a unit
    export const of = (area: HTMLElement, scrollContainer: HTMLElement, manager: TracksManager, range: TimelineRange,
                       audioUnit: AudioUnitBox, position: ppqn, duration: ppqn): Option<Rect> => {
        const track = noteTrackOf(manager, audioUnit).unwrapOrUndefined()
        if (!isDefined(track)) {return Option.None}
        const {x, width} = area.getBoundingClientRect()
        const {y, height} = track.element.getBoundingClientRect()
        const {top, height: visibleHeight} = scrollContainer.getBoundingClientRect()
        const start = range.unitToX(position)
        return intersectRect({x: x + start, y, width: range.unitToX(position + duration) - start, height},
            {x, y: top, width, height: visibleHeight})
    }
}
