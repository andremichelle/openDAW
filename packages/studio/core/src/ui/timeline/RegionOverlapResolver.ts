import {EmptyExec, Editing, Exec, int, tryCatch, UUID} from "@opendaw/lib-std"
import {PPQN, ppqn} from "@opendaw/lib-dsp"
import {AnyRegionBoxAdapter, BoxAdapters, TrackBoxAdapter, TrackType} from "@opendaw/studio-adapters"
import {RegionModifyStrategies} from "./RegionModifyStrategies"
import {RegionClipResolver} from "./RegionClipResolver"
import {RegionKeepExistingResolver} from "./RegionKeepExistingResolver"
import {RegionPushExistingResolver} from "./RegionPushExistingResolver"
import {StudioPreferences} from "../../StudioPreferences"
import {ProjectApi} from "../../project"
import {TrackResolver} from "./TrackResolver"

export class RegionOverlapResolver {
    readonly #editing: Editing
    readonly #projectApi: ProjectApi
    readonly #boxAdapters: BoxAdapters

    constructor(editing: Editing, projectApi: ProjectApi, boxAdapters: BoxAdapters) {
        this.#editing = editing
        this.#projectApi = projectApi
        this.#boxAdapters = boxAdapters
    }

    apply(tracks: ReadonlyArray<TrackBoxAdapter>,
          adapters: ReadonlyArray<AnyRegionBoxAdapter>,
          strategy: RegionModifyStrategies,
          deltaIndex: int,
          changes: (trackResolver: TrackResolver) => void): void {
        const behaviour = StudioPreferences.settings.editing["overlapping-regions-behaviour"]
        if (behaviour === "clip") {
            const selected = strategy.selectedModifyStrategy()
            const selection = adapters.map((adapter, index) =>
                `${RegionClipResolver.summarizeRegion(adapter, index)} track ${adapter.trackBoxAdapter.mapOr(track => track.listIndex, -1)} to ${selected.readPosition(adapter)}..${selected.readComplete(adapter)}`)
            const from = adapters.reduce((min, adapter) => Math.min(min, adapter.position, selected.readPosition(adapter)), Infinity) - PPQN.Bar
            const to = adapters.reduce((max, adapter) => Math.max(max, adapter.complete, selected.readComplete(adapter)), -Infinity) + PPQN.Bar
            // diagnostic only: regions near the edit and every invalid one, as short lines (the log buffer cuts objects at 4000 characters)
            const before = tracks.map(track => ({
                track: UUID.toString(track.uuid), listIndex: track.listIndex, count: track.regions.collection.asArray().length,
                regions: track.regions.collection.asArray()
                    .map((region, index) => ({region, index}))
                    .filter(({region}) => region.duration <= 0 || (region.complete >= from && region.position <= to))
                    .map(({region, index}) => RegionClipResolver.summarizeRegion(region, index))
            }))
            const {postProcess, trackResolver} = RegionClipResolver.fromSelection(tracks, adapters, strategy, deltaIndex)
            this.#editing.modify(() => {
                changes(trackResolver)
                postProcess()
            })
            const {status, error} = tryCatch(() => RegionClipResolver.validateTracks(tracks))
            if (status === "failure") {
                console.debug("regions-before", {deltaIndex, showOrigin: strategy.showOrigin(), selection})
                before.forEach(track => console.debug("regions-before-track", track))
                throw error
            }
        } else if (behaviour === "push-existing") {
            const {postProcess, trackResolver} = RegionPushExistingResolver.fromSelection(
                tracks, adapters, strategy, deltaIndex, this.#projectApi, this.#boxAdapters)
            this.#editing.modify(() => {
                changes(trackResolver)
                postProcess()
            })
        } else {
            // an automation lane belongs to one parameter, there is no lane to move a region to, so it clips
            const lanes = tracks.filter(track => track.type === TrackType.Value)
            const onLane = (adapter: AnyRegionBoxAdapter): boolean => lanes.some(lane => lane.listIndex
                === adapter.trackBoxAdapter.unwrap("trackBoxAdapter").listIndex + deltaIndex)
            const {postProcess, trackResolver} = RegionKeepExistingResolver.fromSelection(
                tracks.filter(track => track.type !== TrackType.Value), adapters.filter(adapter => !onLane(adapter)),
                strategy, deltaIndex, this.#projectApi, this.#boxAdapters)
            const clip = lanes.length === 0 ? EmptyExec
                : RegionClipResolver.fromSelection(lanes, adapters.filter(onLane), strategy, deltaIndex).postProcess
            this.#editing.modify(() => {
                changes(trackResolver)
                postProcess()
                clip()
            })
            RegionClipResolver.validateTracks(lanes)
        }
    }

    /**
     * For range-based operations (drop, duplicate).
     * Returns the target track to use (may differ from input track for keep-existing mode).
     */
    resolveTargetTrack(track: TrackBoxAdapter, position: ppqn, complete: ppqn): TrackBoxAdapter {
        const behaviour = StudioPreferences.settings.editing["overlapping-regions-behaviour"]
        if (behaviour === "keep-existing") {
            return RegionKeepExistingResolver
                .resolveTargetTrack(track, position, complete, this.#projectApi, this.#boxAdapters)
        }
        return track
    }

    /**
     * Creates a resolver function for range-based operations (to be called inside an existing transaction).
     * Call this BEFORE creating the region to capture the "before" state.
     * Then call the returned function AFTER creating the region.
     */
    fromRange(track: TrackBoxAdapter, position: ppqn, complete: ppqn): Exec {
        const behaviour = StudioPreferences.settings.editing["overlapping-regions-behaviour"]
        if (behaviour === "clip" || (behaviour === "keep-existing" && track.type === TrackType.Value)) {
            const solver = RegionClipResolver.fromRange(track, position, complete)
            return () => {
                solver()
                RegionClipResolver.validateTrack(track)
            }
        } else if (behaviour === "push-existing") {
            return RegionPushExistingResolver.fromRange(track, position, complete, this.#projectApi, this.#boxAdapters)
        } else {
            // keep-existing: nothing to do after creation - caller should use resolveTargetTrack before creating
            return () => {}
        }
    }
}