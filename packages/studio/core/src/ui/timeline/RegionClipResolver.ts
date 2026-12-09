import {asDefined, Exec, int, isDefined, mod, panic, UUID} from "@opendaw/lib-std"
import {Event, EventCollection, PPQN, ppqn, TimeBase} from "@opendaw/lib-dsp"
import {
    AnyRegionBoxAdapter,
    RegionEditing,
    RegionOverlap,
    TrackBoxAdapter,
    UnionAdapterTypes
} from "@opendaw/studio-adapters"
import {RegionModifyStrategies} from "./RegionModifyStrategies"
import {TrackResolver} from "./TrackResolver"

export type ClipTask = {
    type: "delete"
    region: AnyRegionBoxAdapter
} | {
    type: "separate"
    region: AnyRegionBoxAdapter
    begin: ppqn
    end: ppqn
} | {
    type: "start"
    region: AnyRegionBoxAdapter
    position: ppqn
} | {
    type: "complete"
    region: AnyRegionBoxAdapter
    position: ppqn
}

export interface Mask extends Event {complete: ppqn}

// A region's duration is stored as float32, and seconds-based audio regions carry double-precision
// ppqn drift (their ppqn is derived from seconds via the tempo map, e.g. complete = mask.complete + 2e-12).
// So a clip whose remainder falls below ~one float32 ulp truncates to duration 0, and later trips
// validateTrack / createTasksFromMasks (#1003). Treat a region within this tolerance of a mask boundary
// as touching it, so it is deleted rather than clipped to a zero-width sliver. The tolerance tracks
// float32 precision at the boundary magnitude (so it scales with project length) and is musically nil.
const {boundaryTolerance} = RegionOverlap

export class RegionClipResolver {
    static fromSelection(tracks: ReadonlyArray<TrackBoxAdapter>,
                         adapters: ReadonlyArray<AnyRegionBoxAdapter>,
                         strategy: RegionModifyStrategies,
                         deltaIndex: int = 0): { postProcess: Exec, trackResolver: TrackResolver } {
        const clipResolvers: Map<int, RegionClipResolver> =
            new Map(tracks.map(track => ([track.listIndex, new RegionClipResolver(strategy, track)])))
        adapters.forEach(adapter => {
            const index = adapter.trackBoxAdapter.unwrap("trackBoxAdapter").listIndex + deltaIndex
            asDefined(clipResolvers.get(index), `Cannot find clip resolver for index(${index})`)
                .addMask(adapter)
        })
        const tasks = Array.from(clipResolvers.values()).flatMap(resolver => resolver.#createSolver())
        return {
            postProcess: () => tasks.forEach(task => task()),
            trackResolver: TrackResolver.Identity
        }
    }

    static fromRange(track: TrackBoxAdapter, position: ppqn, complete: ppqn): Exec {
        // IdentityIncludeOrigin will include selected regions
        const clipResolver = new RegionClipResolver(RegionModifyStrategies.IdentityIncludeOrigin, track)
        clipResolver.addMaskRange(position, complete)
        return clipResolver.#createSolver()
    }

    static validateTracks(tracks: ReadonlyArray<TrackBoxAdapter>): void {
        for (const track of tracks) {this.validateTrack(track)}
    }

    static validateTrack(track: TrackBoxAdapter): void {
        const array = track.regions.collection.asArray()
        if (array.length === 0) {return}
        let prev = array[0]
        if (prev.duration <= 0) {
            RegionClipResolver.#reportInvalid("regions-duration", track, array, 0)
            return panic(`duration(${prev.duration}) must be positive`)
        }
        for (let i = 1; i < array.length; i++) {
            const next = array[i]
            if (next.duration <= 0) {
                RegionClipResolver.#reportInvalid("regions-duration", track, array, i)
                return panic(`duration(${next.duration}) must be positive`)
            }
            const overlaps = !RegionOverlap.endsAtSuccessor(prev.box)
                && prev.complete > next.position + boundaryTolerance(next.position)
            if (overlaps) {
                RegionClipResolver.#reportInvalid("regions-overlap", track, array, i)
                return panic(`regions overlap: prev.complete(${prev.complete}) > next.position(${next.position})`)
            }
            prev = next
        }
    }

    // Diagnostic only (live errors 1054, 1357): a region's state for the shipped log buffer.
    static describeRegion(region: AnyRegionBoxAdapter, index: int) {
        return {
            i: index,
            uuid: UUID.toString(region.uuid),
            type: region.isAudioRegion() ? "audio" : region.isNoteRegion() ? "note" : "value",
            timeBase: region.isAudioRegion() ? region.box.timeBase.getValue() : undefined,
            // the report scrubber blanks the time base name, so it is repeated as a flag (live errors 1390, 1391)
            seconds: region.isAudioRegion() ? region.box.timeBase.getValue() === TimeBase.Seconds : undefined,
            rawDuration: region.isAudioRegion() ? region.box.duration.getValue() : undefined,
            rawLoopDuration: region.isAudioRegion() ? region.box.loopDuration.getValue() : undefined,
            position: region.position,
            duration: region.duration,
            complete: region.complete,
            loopOffset: region.loopOffset,
            loopDuration: region.loopDuration,
            mute: region.mute,
            mirrored: region.isMirrowed,
            selected: region.isSelected
        }
    }

    static describeTrack(track: TrackBoxAdapter) {
        const regions = track.regions.collection.asArray()
        return {
            track: UUID.toString(track.uuid),
            trackType: track.type,
            listIndex: track.listIndex,
            count: regions.length,
            regions: regions.map(RegionClipResolver.describeRegion)
        }
    }

    // Diagnostic only: one short line per region, the log buffer cuts every logged object at 4000 characters.
    static summarizeRegion(region: AnyRegionBoxAdapter, index: int): string {
        const kind = region.isAudioRegion()
            ? `audio/${region.box.timeBase.getValue() === TimeBase.Seconds ? "s" : "m"} raw ${region.box.duration.getValue()}/${region.box.loopDuration.getValue()}`
            : region.isNoteRegion() ? "note" : "value"
        const flags = `${region.isSelected ? " selected" : ""}${region.mute ? " mute" : ""}${region.isMirrowed ? " mirrored" : ""}`
        return `${index} ${UUID.toString(region.uuid).slice(0, 8)} ${kind} ${region.position}+${region.duration} loop ${region.loopOffset}/${region.loopDuration}${flags}`
    }

    // Diagnostic only: the track around the failing region, so the culprit survives the 4000 characters cut.
    static #reportInvalid(label: string, track: TrackBoxAdapter, regions: ReadonlyArray<AnyRegionBoxAdapter>, index: int): void {
        console.debug(label, {
            track: UUID.toString(track.uuid), trackType: track.type, listIndex: track.listIndex, count: regions.length, index,
            prev: index > 0 ? RegionClipResolver.describeRegion(regions[index - 1], index - 1) : undefined,
            next: RegionClipResolver.describeRegion(regions[index], index),
            regions: regions.slice(Math.max(0, index - 8), index + 9)
                .map((region, offset) => RegionClipResolver.summarizeRegion(region, Math.max(0, index - 8) + offset))
        })
        console.debug(`${label}-tempo`, RegionClipResolver.describeTempo(track, regions[index].position))
    }

    // Diagnostic only (live errors 1390, 1391): the tempo a seconds region converts its duration with.
    static describeTempo(track: TrackBoxAdapter, position: ppqn) {
        const {timelineBoxAdapter, tempoMap} = track.context
        return {
            bpm: timelineBoxAdapter.box.bpm.getValue(),
            tempoEvents: timelineBoxAdapter.tempoTrackEvents.mapOr(collection => collection.events.asArray().length, 0),
            secondsOfBar: tempoMap.intervalToSeconds(position, position + PPQN.Bar),
            ppqnOfSecond: tempoMap.intervalToPPQN(tempoMap.ppqnToSeconds(position), tempoMap.ppqnToSeconds(position) + 1.0)
        }
    }

    static createTasksFromMasks(regionIterator: Iterable<AnyRegionBoxAdapter>,
                                maxComplete: ppqn,
                                masks: ReadonlyArray<Mask>,
                                showOrigin: boolean): ReadonlyArray<ClipTask> {
        const tasks: Array<ClipTask> = []
        for (const region of regionIterator) {
            if (region.position >= maxComplete) {break}
            if (region.isSelected && !showOrigin) {continue}
            if (region.duration <= 0) {return panic(`Invalid duration(${region.duration})`)}
            const overlapping = masks.filter(mask => region.position < mask.complete && region.complete > mask.position)
            if (overlapping.length === 0) {continue}
            for (let i = overlapping.length - 1; i >= 0; i--) {
                const {position, complete} = overlapping[i]
                const positionIn: boolean = region.position >= position - boundaryTolerance(position)
                const completeIn: boolean = region.complete <= complete + boundaryTolerance(complete)
                if (positionIn && completeIn) {
                    tasks.push({type: "delete", region})
                    break
                } else if (!positionIn && !completeIn) {
                    tasks.push({type: "separate", region, begin: position, end: complete})
                } else if (completeIn) {
                    tasks.push({type: "complete", region, position})
                } else {
                    tasks.push({type: "start", region, position: complete})
                }
            }
        }
        return tasks
    }

    // Fold a within-tolerance remainder into the empty side so RegionEditing.clip never carves a degenerate part.
    static classifySeparation(region: AnyRegionBoxAdapter, begin: ppqn, end: ppqn):
        "delete" | "start" | "complete" | "clip" {
        const leftEmpty = begin <= region.position // position is an Int32 box field, so the left edge never drifts
        const rightEmpty = end >= region.complete - boundaryTolerance(region.complete)
        if (leftEmpty && rightEmpty) {return "delete"}
        if (leftEmpty) {return "start"}
        if (rightEmpty) {return "complete"}
        return "clip"
    }

    static sortAndJoinMasks(masks: ReadonlyArray<Mask>): ReadonlyArray<Mask> {
        if (masks.length === 0) {return panic("No clip-masks to solve")}
        if (masks.length === 1) {return [masks[0]]}
        // Sort by position (start time) - create a copy to avoid mutating input
        const sorted = [...masks].sort(EventCollection.DefaultComparator)
        const merged: Array<Mask> = []
        let current: Mask = sorted[0]
        for (let i = 1; i < sorted.length; i++) {
            const next = sorted[i]
            // Check if the next mask overlaps or is adjacent to the current. Use the float32 boundary
            // tolerance (see #1003): seconds-based masks carry ppqn drift, so two masks that should abut
            // can sit a sub-ulp gap apart. Merging within tolerance prevents carving the ground region
            // into a zero-width sliver between them (#287).
            if (next.position <= current.complete + boundaryTolerance(current.complete)) {
                // Merge: extend current to cover both ranges
                current = {
                    type: "range",
                    position: current.position,
                    complete: Math.max(current.complete, next.complete)
                }
            } else {
                // No overlap or adjacency: save current and move to next
                merged.push(current)
                current = next
            }
        }
        merged.push(current)
        return merged
    }

    readonly #strategy: RegionModifyStrategies
    readonly #ground: TrackBoxAdapter
    readonly #masks: Array<Mask>

    constructor(strategy: RegionModifyStrategies, ground: TrackBoxAdapter) {
        this.#strategy = strategy
        this.#ground = ground
        this.#masks = []
    }

    addMask(region: AnyRegionBoxAdapter): void {
        const strategy = this.#strategy.selectedModifyStrategy()
        this.addMaskRange(strategy.readPosition(region), strategy.readComplete(region))
    }

    addMaskRange(position: ppqn, complete: ppqn): void {
        this.#masks.push({type: "range", position, complete})
    }

    #createSolver(): Exec {
        const masks = RegionClipResolver.sortAndJoinMasks(this.#masks)
        const maxComplete = masks.reduce((max, mask) => Math.max(max, mask.complete), 0)
        const tasks = RegionClipResolver.createTasksFromMasks(
            this.#ground.regions.collection.iterateRange(0, maxComplete),
            maxComplete, masks, this.#strategy.showOrigin())
        this.#masks.length = 0
        return () => this.#executeTasks(tasks)
    }

    #executeTasks(tasks: ReadonlyArray<ClipTask>): void {
        const sorted = tasks.toSorted(({type: a}, {type: b}) => {
            if (a === "delete" && b !== "delete") {return 1}
            if (b === "delete" && a !== "delete") {return -1}
            return 0
        })
        const claimed = this.#claimedStarts(tasks)
        // a seconds region ends at its successor, so a remainder starting on another region's start is empty (#1186)
        const emptyRemainder = (region: AnyRegionBoxAdapter, start: ppqn): boolean =>
            RegionOverlap.endsAtSuccessor(region.box) && claimed.some(position => Math.abs(position - start) <= boundaryTolerance(start))
        sorted.forEach(task => {
            const {type, region} = task
            switch (type) {
                case "delete":
                    region.box.delete()
                    break
                case "start": {
                    // Round the new start UP to an integer. `position` is Int32, so a fractional mask
                    // boundary (seconds-based region) would truncate on store and desync from the Float32
                    // loop fields, leaving the region overlapping the clip by the dropped fraction (#287).
                    const start = Math.ceil(task.position)
                    if (emptyRemainder(region, start)) {region.box.delete()} else {this.#trimStart(region, start)}
                    break
                }
                case "complete":
                    // Round the new end DOWN to an integer, for the same reason.
                    this.#trimComplete(region, Math.floor(task.position))
                    break
                case "separate": {
                    const begin = Math.floor(task.begin)
                    const end = Math.ceil(task.end)
                    switch (RegionClipResolver.classifySeparation(region, begin, end)) {
                        case "delete": region.box.delete(); break
                        case "start":
                            if (emptyRemainder(region, end)) {region.box.delete()} else {this.#trimStart(region, end)}
                            break
                        case "complete": this.#trimComplete(region, begin); break
                        case "clip":
                            if (emptyRemainder(region, end)) {this.#trimComplete(region, begin)} else {RegionEditing.clip(region, begin, end)}
                            break
                    }
                    break
                }
            }
        })
    }

    // Where the regions that are not seconds remainders start once the tasks ran: untouched regions keep theirs,
    // trimmed ones and the right parts of separated ones start at the mask end.
    #claimedStarts(tasks: ReadonlyArray<ClipTask>): ReadonlyArray<ppqn> {
        const byRegion = new Map(tasks.map(task => [task.region, task]))
        return this.#ground.regions.collection.asArray().flatMap((region): ReadonlyArray<ppqn> => {
            const task = byRegion.get(region)
            if (!isDefined(task)) {return [region.position]}
            if (RegionOverlap.endsAtSuccessor(region.box)) {return []}
            switch (task.type) {
                case "delete": return []
                case "complete": return [region.position]
                case "start": return [Math.ceil(task.position)]
                case "separate": {
                    const begin = Math.floor(task.begin)
                    const end = Math.ceil(task.end)
                    switch (RegionClipResolver.classifySeparation(region, begin, end)) {
                        case "delete": return []
                        case "start": return [end]
                        case "complete": return [region.position]
                        case "clip": return [region.position, end]
                    }
                }
            }
        })
    }

    #trimStart(region: AnyRegionBoxAdapter, position: ppqn): void {
        if (!UnionAdapterTypes.isLoopableRegion(region)) {return panic("Not yet implemented")}
        if (position >= region.complete - boundaryTolerance(region.complete)) {return region.box.delete()}
        const delta = position - region.position
        const oldDuration = region.duration
        const oldLoopOffset = region.loopOffset
        const oldLoopDuration = region.loopDuration
        region.position = position
        region.duration = oldDuration - delta
        region.loopOffset = mod(oldLoopOffset + delta, oldLoopDuration)
    }

    #trimComplete(region: AnyRegionBoxAdapter, complete: ppqn): void {
        if (!UnionAdapterTypes.isLoopableRegion(region)) {return panic("Not yet implemented")}
        if (complete <= region.position) {return region.box.delete()}
        region.duration = complete - region.position
    }
}