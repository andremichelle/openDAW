import {clamp, unitValue} from "@opendaw/lib-std"
import {EventCollection, ppqn, TempoMap} from "@opendaw/lib-dsp"
import {AudioRegionBoxAdapter, WarpMarkerBoxAdapter} from "@opendaw/studio-adapters"

export namespace AudioRegionWindow {
    export type Range = Readonly<{ start: unitValue, end: unitValue }>

    const warpedSeconds = (markers: EventCollection<WarpMarkerBoxAdapter>, local: ppqn): number => {
        const array = markers.asArray()
        if (array.length < 2) {return 0.0}
        const index = clamp(markers.floorLastIndex(local), 0, array.length - 2)
        const left = array[index], right = array[index + 1]
        const rate = (right.seconds - left.seconds) / (right.position - left.position)
        return left.seconds + (local - left.position) * rate
    }

    // the part of the region's file the first loop cycle plays, normalised to the file's length
    export const of = (region: AudioRegionBoxAdapter, tempoMap: TempoMap): Range => {
        const fileSeconds = region.optFile.mapOr(file => file.endInSeconds - file.startInSeconds, 0.0)
        const {position, duration, loopOffset, loopDuration} = region
        if (fileSeconds <= 0.0 || loopDuration <= 0.0) {return {start: 0.0, end: 1.0}}
        const localStart = ((loopOffset % loopDuration) + loopDuration) % loopDuration
        const localEnd = Math.min(localStart + duration, loopDuration)
        const rawStart = position - localStart
        const offset = region.waveformOffset.getValue()
        const secondsAt = (local: ppqn): number => region.optWarpMarkers.match({
            none: () => tempoMap.ppqnToSeconds(rawStart + local) - tempoMap.ppqnToSeconds(rawStart),
            some: markers => warpedSeconds(markers, local)
        }) + offset
        const start = clamp(secondsAt(localStart) / fileSeconds, 0.0, 1.0)
        const end = clamp(secondsAt(localEnd) / fileSeconds, 0.0, 1.0)
        return start < end ? {start, end} : {start: 0.0, end: 1.0}
    }
}
