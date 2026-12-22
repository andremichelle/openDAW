import {isDefined, Option} from "@opendaw/lib-std"
import {ppqn} from "@opendaw/lib-dsp"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {TrackType} from "@opendaw/studio-adapters"
import {TimelineRange} from "@opendaw/studio-core"
import {intersectRect, Rect} from "@/ui/tour/TourPlacement"
import {TracksManager} from "./TracksManager"

export namespace LaneRect {
    // the visible part of a time span on the first note lane of a unit
    export const of = (area: HTMLElement, scrollContainer: HTMLElement, manager: TracksManager, range: TimelineRange,
                       audioUnit: AudioUnitBox, position: ppqn, duration: ppqn): Option<Rect> => {
        const track = manager.tracks().find(({trackBoxAdapter, audioUnitBoxAdapter}) =>
            trackBoxAdapter.type === TrackType.Notes && audioUnitBoxAdapter.mapOr(({box}) => box === audioUnit, false))
        if (!isDefined(track)) {return Option.None}
        const {x, width} = area.getBoundingClientRect()
        const {y, height} = track.element.getBoundingClientRect()
        const {top, height: visibleHeight} = scrollContainer.getBoundingClientRect()
        const start = range.unitToX(position)
        return intersectRect({x: x + start, y, width: range.unitToX(position + duration) - start, height},
            {x, y: top, width, height: visibleHeight})
    }
}
