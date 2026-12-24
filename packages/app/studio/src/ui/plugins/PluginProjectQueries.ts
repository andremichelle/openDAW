import {asInstanceOf, Exec, int, isDefined, Option, panic, Terminable, unitValue, UUID} from "@opendaw/lib-std"
import {ppqn, PPQN} from "@opendaw/lib-dsp"
import {Box} from "@opendaw/lib-box"
import {
    AudioBusBoxAdapter, AudioFileBoxAdapter, AudioUnitBoxAdapter, AutomatableParameterFieldAdapter, DeviceBoxUtils, DeviceHost, InstrumentCompositeCellBoxAdapter, InstrumentFactories,
    PluginEditorContext, PresetEncoder, TrackType
} from "@opendaw/studio-adapters"
import {AudioFileBox, NoteClipBox, NoteEventBox, NoteEventCollectionBox, NoteRegionBox, TrackBox} from "@opendaw/studio-boxes"
import {PluginPackages, PresetStorage, Project, RecordTrack} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {DragSample} from "@/ui/AnyDragData"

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

    // a pattern becomes a looped note region on the first notes track of the unit that is free there
    export const toPianoRoll = (project: Project, unit: AudioUnitBoxAdapter, name: string, duration: ppqn,
                                notes: ReadonlyArray<PluginEditorContext.Note>, clear: Exec): void => {
        const {editing, api, engine, userEditingManager} = project
        const position = Math.max(0, Math.floor(engine.position.getValue() / PPQN.Bar) * PPQN.Bar)
        const length = Math.max(PPQN.Bar * 8, duration)
        editing.modify(() => {
            const free = unit.tracks.collection.adapters().find(track => track.type === TrackType.Notes && track.regions.collection.asArray()
                .every(region => region.position + region.duration <= position || region.position >= position + length))
            const track = free?.box ?? RecordTrack.createBelow(unit.box, TrackType.Notes)
            const region = api.createNoteRegion({trackBox: track, position, duration: length, loopDuration: duration, name})
            notes.forEach(note => api.createNoteEvent({owner: region, ...note}))
            clear()
            userEditingManager.timeline.edit(region)
        })
    }

    // the notes of the first selected note region or clip, none without one
    const isOnUnit = (selected: NoteRegionBox | NoteClipBox, unit: AudioUnitBoxAdapter): boolean =>
        (selected instanceof NoteRegionBox ? selected.regions : selected.clips).targetVertex
            .flatMap(({box: track}) => track instanceof TrackBox ? track.tracks.targetVertex : Option.None)
            .mapOr(({box: owner}) => owner === unit.box, false)

    // the notes of the selected region or clip, with `unit` only of one on its tracks
    export const selectedNotes = (project: Project, unit?: AudioUnitBoxAdapter): Option<PluginEditorContext.Notes> =>
        Option.wrap(project.selection.selected().map(({box: selected}) => selected)
            .find((selected): selected is NoteRegionBox | NoteClipBox =>
                (selected instanceof NoteRegionBox || selected instanceof NoteClipBox)
                && (!isDefined(unit) || isOnUnit(selected, unit)))).map(selected => ({
            kind: selected instanceof NoteRegionBox ? "region" : "clip",
            duration: selected instanceof NoteRegionBox ? selected.loopDuration.getValue() : selected.duration.getValue(),
            notes: selected.events.targetVertex.mapOr(({box: collection}) => asInstanceOf(collection, NoteEventCollectionBox)
                .events.pointerHub.incoming().map(({box: event}) => asInstanceOf(event, NoteEventBox))
                .map(event => ({position: event.position.getValue(), duration: event.duration.getValue(),
                    pitch: event.pitch.getValue(), velocity: event.velocity.getValue()})), [])
        }))

    // a note played on the unit, held until the returned terminable ends or for `duration`
    export const audition = (project: Project, unit: AudioUnitBoxAdapter, pitch: int, velocity: unitValue, duration?: ppqn): Terminable => {
        const {engine} = project
        if (!isDefined(duration)) {return project.captureDevices.playKey(unit.uuid, pitch, velocity)}
        engine.noteSignal({type: "note-audition", uuid: unit.uuid, pitch, duration, velocity})
        return Terminable.Empty
    }

    // the pad of a Playfield cell the device sits in
    export const padKey = (deviceHost: DeviceHost): Option<int> => deviceHost.asCompositeCell().flatMap(cell =>
        cell instanceof InstrumentCompositeCellBoxAdapter && cell.isPad ? Option.wrap(cell.indexField.getValue()) : Option.None)

    // the unit as an instrument preset of the device `boxName`
    export const savePreset = async (boxName: string, unit: AudioUnitBoxAdapter,
                                     {uuid, name, description}: { readonly uuid: string, readonly name: string, readonly description: string }) => {
        const audioUnitBox = unit.box
        const bytes = PresetEncoder.encode(audioUnitBox, {
            excludeEffect: (effect: Box) => DeviceBoxUtils.isChainEffectOf(effect, audioUnitBox)
        })
        const now = Date.now()
        const key = PluginPackages.byBoxType(boxName).mapOr(({manifest}) => manifest.key, boxName)
        const isInstrument = (entry: string): entry is InstrumentFactories.Keys => Object.keys(InstrumentFactories.Named).includes(entry)
        const device = isInstrument(key) ? key : panic(`${key} is no instrument`)
        const id = UUID.validateString(uuid) ? uuid : panic(`${uuid} is no uuid`)
        await PresetStorage.save({category: "instrument", uuid: id, name, device, description, created: now, modified: now}, bytes)
    }

    export const isAutomated = (unit: AudioUnitBoxAdapter, parameter: AutomatableParameterFieldAdapter): boolean =>
        unit.tracks.controls(parameter.field).nonEmpty()

    // Create Automation (a value track, unless the parameter has one) or Remove Automation, in one edit
    export const automate = (project: Project, unit: AudioUnitBoxAdapter, parameter: AutomatableParameterFieldAdapter,
                             create: boolean): void => {
        const {tracks} = unit
        if (create) {
            project.editing.modify(() => {
                if (parameter.track.isEmpty()) {tracks.create(TrackType.Value, parameter.field)}
            })
        } else {
            project.editing.modify(() => parameter.track.ifSome(track => tracks.delete(track)))
        }
    }

    // the drag of an audio file, as the sample browser starts it
    export const dragSample = (project: Project, file: AudioFileBox): DragSample => {
        const info = project.boxAdapters.adapterFor(file, AudioFileBoxAdapter).info
        return {
            type: "sample",
            sample: {
                uuid: UUID.toString(file.address.uuid), name: file.fileName.getValue(), bpm: 0,
                duration: file.endInSeconds.getValue(),
                sample_rate: info.mapOr(({sampleRate}) => sampleRate, 0), origin: "import"
            }
        }
    }
}
