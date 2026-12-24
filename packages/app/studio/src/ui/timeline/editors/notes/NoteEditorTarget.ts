import {AudioUnitBox} from "@opendaw/studio-boxes"
import {AudioUnitBoxAdapter, NoteRegionBoxAdapter, TrackBoxAdapter, TrackType} from "@opendaw/studio-adapters"
import {isAbsent, isDefined, isInstanceOf, Option} from "@opendaw/lib-std"
import {Project} from "@opendaw/studio-core"

// what the piano roll edits when it is opened by its own button
export namespace NoteEditorTarget {
    const NewBars = 4

    const noteTracksOf = (unit: AudioUnitBoxAdapter): ReadonlyArray<TrackBoxAdapter> =>
        unit.tracks.values().filter(({type}) => type === TrackType.Notes)

    // of the chosen instrument, else of the first one that plays notes
    const tracksOf = ({rootBoxAdapter, userEditingManager, boxAdapters}: Project): ReadonlyArray<TrackBoxAdapter> => {
        const edited = userEditingManager.audioUnit.get()
            .flatMap(({box}) => isInstanceOf(box, AudioUnitBox) ? Option.wrap(boxAdapters.adapterFor(box, AudioUnitBoxAdapter)) : Option.None)
        const tracks = edited.mapOr(noteTracksOf, [])
        return tracks.length > 0 ? tracks : rootBoxAdapter.audioUnits.adapters()
            .map(noteTracksOf).find(({length}) => length > 0) ?? []
    }

    /**
     * Opens the notes of the chosen instrument: those at the playhead, else its first, else a new empty region.
     * False without an instrument that plays notes.
     */
    export const open = (project: Project): boolean => {
        const tracks = tracksOf(project)
        const track = tracks.at(0)
        if (isAbsent(track)) {return false}
        const {api, editing, engine, timelineBoxAdapter, userEditingManager: {timeline}} = project
        const isEdited = tracks.some(({regions, clips}) => regions.collection.asArray().some(({box}) => timeline.isEditing(box))
            || clips.collection.adapters().some(({box}) => timeline.isEditing(box)))
        if (isEdited) {return true}
        const regions = track.regions.collection.asArray().filter(region => isInstanceOf(region, NoteRegionBoxAdapter))
        const position = engine.position.getValue()
        const region = regions.find(({position: start, complete}) => start <= position && position < complete) ?? regions.at(0)
        editing.modify(() => {
            if (isDefined(region)) {
                timeline.edit(region.box)
            } else {
                const duration = timelineBoxAdapter.signatureTrack.barLengthAt(0) * NewBars
                api.createTrackRegion(track.box, 0, duration).ifSome(box => timeline.edit(box))
            }
        })
        return true
    }
}
