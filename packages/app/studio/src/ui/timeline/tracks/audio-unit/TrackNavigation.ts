import {clamp, int, isAbsent, isDefined, Nullable, Option} from "@opendaw/lib-std"
import {ppqn} from "@opendaw/lib-dsp"
import {AnyRegionBoxAdapter, AudioUnitBoxAdapter, TrackType} from "@opendaw/studio-adapters"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {AudioUnitType} from "@opendaw/studio-enums"
import {Project} from "@opendaw/studio-core"
import {TrackGrouping} from "./TrackGrouping"

export namespace TrackNavigation {
    const indexOfEdited = (project: Project, units: ReadonlyArray<AudioUnitBox>): int =>
        TrackGrouping.editedTrack(project).mapOr(edited => {
            const index = units.indexOf(edited)
            if (index !== -1) {return index}
            const ancestors = project.audioUnitLayout.snapshot.row(edited).mapOr(row => row.ancestors, [])
            return units.findLastIndex(unit => ancestors.includes(unit))
        }, -1)

    // the region under the position, else the nearest before, else the first
    export const regionAt = (unit: AudioUnitBoxAdapter, position: ppqn): Option<AnyRegionBoxAdapter> => {
        const tracks = unit.tracks.values().filter(({type}) => type === TrackType.Notes || type === TrackType.Audio)
        const before = tracks.map(track => track.regions.collection.lowerEqual(position)).filter(region => isDefined(region))
        const under = before.find(({complete}) => position < complete)
        if (isDefined(under)) {return Option.wrap(under)}
        const nearest = before.reduce<Nullable<AnyRegionBoxAdapter>>((best, region) =>
            isAbsent(best) || region.position > best.position ? region : best, null)
        if (isDefined(nearest)) {return Option.wrap(nearest)}
        return Option.wrap(tracks.flatMap(track => track.regions.collection.asArray().slice(0, 1))
            .toSorted((left, right) => left.position - right.position).at(0))
    }

    export const step = (project: Project, direction: 1 | -1): Option<AudioUnitBox> => {
        const units = project.audioUnitLayout.snapshot.visibleRows.map(({unit}) => unit)
            .filter(unit => unit.type.getValue() !== AudioUnitType.Output)
        if (units.length === 0) {return Option.None}
        const current = indexOfEdited(project, units)
        const next = current === -1
            ? direction === 1 ? 0 : units.length - 1
            : clamp(current + direction, 0, units.length - 1)
        if (next === current) {return Option.None}
        const unit = units[next]
        project.userEditingManager.audioUnit.edit(unit.editing)
        TrackGrouping.selectTracks(project, [unit])
        return Option.wrap(unit)
    }

    export const editRegionAt = (project: Project, unit: AudioUnitBox, position: ppqn): void =>
        regionAt(project.boxAdapters.adapterFor(unit, AudioUnitBoxAdapter), position)
            .ifSome(({box}) => project.userEditingManager.timeline.editIfDifferent(box))
}
