import {asInstanceOf, int, isDefined, Option} from "@opendaw/lib-std"
import {ppqn} from "@opendaw/lib-dsp"
import {AudioBusBoxAdapter, AudioUnitBoxAdapter, PluginEditorContext, TrackType} from "@opendaw/studio-adapters"
import {NoteClipBox, NoteEventBox, NoteEventCollectionBox, NoteRegionBox} from "@opendaw/studio-boxes"
import {Project} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"

// What a plugin editor reads from and writes to the project, the same for an editor in the page and in a frame
export namespace PluginProjectQueries {
    // the name the unit's input gives a note (a Playfield pad), none for a plain instrument
    export const noteName = (unit: AudioUnitBoxAdapter, note: int): Option<string> => unit.inputAdapter.flatMap(input =>
        input instanceof AudioBusBoxAdapter || !isDefined(input.noteName) ? Option.None : input.noteName(note))

    export const hasNotesTrack = (unit: AudioUnitBoxAdapter): boolean =>
        unit.tracks.collection.adapters().some(track => track.type === TrackType.Notes)

    // a note region at the playhead (or a clip in the first free slot) on the unit's first notes track, in one edit
    export const exportNotes = (service: StudioService, unit: AudioUnitBoxAdapter, name: string, duration: ppqn,
                                notes: ReadonlyArray<PluginEditorContext.Note>, target?: "region" | "clip"): boolean => {
        const {project: {editing, api, engine}} = service
        const track = unit.tracks.collection.adapters().find(each => each.type === TrackType.Notes)
        if (!isDefined(track)) {return false}
        editing.modify(() => {
            const owner: Option<NoteRegionBox | NoteClipBox> = target === "clip"
                ? Option.wrap(api.createNoteClip(track.box, track.clips.collection.getMinFreeIndex(), {name}))
                : api.createTrackRegion(track.box, Math.max(0, service.timeline.snapping.floor(engine.position.getValue())),
                    duration, {name}).map(region => asInstanceOf(region, NoteRegionBox))
            owner.ifSome(created => {
                if (created instanceof NoteClipBox) {created.duration.setValue(duration)}
                notes.forEach(({position, duration: length, pitch, velocity}) =>
                    api.createNoteEvent({owner: created, position, duration: length, pitch, velocity}))
            })
        })
        return true
    }

    // the notes of the first selected note region or clip, none without one
    export const selectedNotes = (project: Project): Option<PluginEditorContext.Notes> =>
        Option.wrap(project.selection.selected().map(({box: selected}) => selected)
            .find((selected): selected is NoteRegionBox | NoteClipBox =>
                selected instanceof NoteRegionBox || selected instanceof NoteClipBox)).map(selected => ({
            kind: selected instanceof NoteRegionBox ? "region" : "clip",
            duration: selected instanceof NoteRegionBox ? selected.loopDuration.getValue() : selected.duration.getValue(),
            notes: selected.events.targetVertex.mapOr(({box: collection}) => asInstanceOf(collection, NoteEventCollectionBox)
                .events.pointerHub.incoming().map(({box: event}) => asInstanceOf(event, NoteEventBox))
                .map(event => ({position: event.position.getValue(), duration: event.duration.getValue(),
                    pitch: event.pitch.getValue(), velocity: event.velocity.getValue()})), [])
        }))
}
