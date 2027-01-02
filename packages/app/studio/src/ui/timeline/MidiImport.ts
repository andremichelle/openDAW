import {
    Arrays,
    byte,
    DefaultObservableValue,
    Errors,
    int,
    isDefined,
    Maybe,
    Option,
    quantizeCeil,
    RuntimeNotifier,
    tryCatch,
    unitValue,
    UUID
} from "@opendaw/lib-std"
import {BoxEditing} from "@opendaw/lib-box"
import {NoteEventBox, NoteEventCollectionBox, NoteRegionBox, TrackBox} from "@opendaw/studio-boxes"
import {AudioUnitBoxAdapter, TrackBoxAdapter, TrackType} from "@opendaw/studio-adapters"
import {PPQN, ppqn} from "@opendaw/lib-dsp"
import {Dialogs} from "@/ui/components/dialogs.tsx"
import {Promises, Wait} from "@opendaw/lib-runtime"
import {Files} from "@opendaw/lib-dom"
import {Project, RegionColorDefaults, TrackHeightDefaults} from "@opendaw/studio-core"
import {ControlType, MidiFile} from "@opendaw/lib-midi"

export namespace MidiImport {
    export const toTracks = async (project: Project, audioUnitBoxAdapter: AudioUnitBoxAdapter,
                                   optStartTrack: Option<TrackBoxAdapter> = Option.None) => {
        const browseResult = await Promises.tryCatch(Files.open())
        if (browseResult.status === "rejected") {
            if (Errors.isAbort(browseResult.error) || Errors.isNotAllowed(browseResult.error)) {return}
            await Dialogs.info({headline: "File Access Error", message: String(browseResult.error)})
            return
        }
        const [file] = browseResult.value
        const readResult = await Promises.tryCatch(file.arrayBuffer())
        if (readResult.status === "rejected") {
            await Dialogs.info({
                headline: "File Read Error",
                message: `'${file.name}' could not be read. The file may be on an inaccessible location.`
            })
            return
        }
        const progress = new DefaultObservableValue(0.0)
        const dialog = RuntimeNotifier.progress({headline: "Import Midi", progress})
        await Wait.frame()
        const formatResult = tryCatch(() => MidiFile.decoder(readResult.value).decode())
        if (formatResult.status === "failure") {
            dialog.terminate()
            Dialogs.info({message: String(formatResult.error)}).then()
            return
        }
        const {value: format} = formatResult
        const {boxGraph, editing} = project
        const fromLane = optStartTrack.nonEmpty()
        let reuseTrackBox: Maybe<TrackBox> = optStartTrack.mapOr(track => track.box,
            Arrays.peekLast(audioUnitBoxAdapter.tracks.collection.adapters())?.box)
        let trackIndex: int = 0
        if (isDefined(reuseTrackBox)) {
            if (reuseTrackBox.type.getValue() === TrackType.Notes && reuseTrackBox.regions.pointerHub.isEmpty()) {
                trackIndex = reuseTrackBox.index.getValue()
            } else {
                trackIndex = reuseTrackBox.index.getValue() + 1
                reuseTrackBox = null
            }
        }
        let lastTime = Date.now()
        function* generate() {
            for (const midiTrack of format.tracks) {
                for (const [channel, midiEvents] of midiTrack.controlEvents) {
                    console.debug(`Importing ${midiEvents.length} events of channel #${channel}.`)
                    if (midiEvents.length === 0) {continue}
                    if (midiEvents.every(event => event.type !== ControlType.NOTE_ON && event.type !== ControlType.NOTE_OFF)) {continue}
                    const map = new Map<byte, { position: ppqn, note: byte, velocity: unitValue }>
                    const notes: Array<{ position: ppqn, duration: ppqn, pitch: byte, velocity: unitValue }> = []
                    let duration = 0 | 0
                    for (const [index, midiEvent] of midiEvents.entries()) {
                        const position = PPQN.fromSignature(midiEvent.ticks / format.timeDivision, 4) | 0
                        midiEvent.accept({
                            noteOn: (note: byte, velocity: number) => map.set(note, {position, note, velocity}),
                            noteOff: (note: byte) => {
                                const data = map.get(note)
                                map.delete(note)
                                if (!isDefined(data)) {return}
                                notes.push({
                                    position: data.position,
                                    duration: position - data.position,
                                    pitch: data.note,
                                    velocity: data.velocity
                                })
                                duration = Math.max(duration, position)
                            }
                        })
                        progress.setValue(index / midiEvents.length)
                        if (Date.now() - lastTime > 16.0) {
                            lastTime = Date.now()
                            yield
                        }
                    }
                    duration = quantizeCeil(duration, PPQN.Bar)
                    if (duration === 0) {
                        console.warn(`Channel #${channel}: no playable notes, skipping region.`)
                        continue
                    }
                    let trackBox: TrackBox
                    if (isDefined(reuseTrackBox)) {
                        trackBox = reuseTrackBox
                        reuseTrackBox = null
                        trackIndex++
                    } else if (fromLane) {
                        trackBox = project.api.createNoteTrack(audioUnitBoxAdapter.box, trackIndex++)
                    } else {
                        trackBox = TrackHeightDefaults.apply(project.userEditingManager.viewStates,
                            TrackBox.create(boxGraph, UUID.generate(), box => {
                                box.type.setValue(TrackType.Notes)
                                box.tracks.refer(audioUnitBoxAdapter.box.tracks)
                                box.index.setValue(trackIndex++)
                                box.target.refer(audioUnitBoxAdapter.box)
                            }))
                    }
                    const collection = NoteEventCollectionBox.create(boxGraph, UUID.generate())
                    notes.forEach(({position, duration: noteDuration, pitch, velocity}) => {
                        NoteEventBox.create(boxGraph, UUID.generate(), box => {
                            box.position.setValue(position)
                            box.duration.setValue(noteDuration)
                            box.pitch.setValue(pitch)
                            box.velocity.setValue(velocity)
                            box.events.refer(collection.events)
                        })
                    })
                    NoteRegionBox.create(boxGraph, UUID.generate(), box => {
                        box.position.setValue(0)
                        box.duration.setValue(duration)
                        box.loopDuration.setValue(duration)
                        box.events.refer(collection.owners)
                        box.hue.setValue(RegionColorDefaults.forTrack(trackBox))
                        box.label.setValue(isDefined(midiTrack.umpGroup)
                            ? `Grp#${midiTrack.umpGroup} Ch#${channel}`
                            : `Ch#${channel}`)
                        box.regions.refer(trackBox.regions)
                    })
                }
            }
        }
        console.time("midi-import")
        // TODO Remove the cast by refactoring
        // use modify and revertPending on error
        const boxEditing = editing as BoxEditing
        const modificationProcess = boxEditing.beginModification()
        const {status, error} = await Promises.tryCatch(Wait.complete(generate()))
        console.timeEnd("midi-import")
        if (status === "resolved") {
            modificationProcess.approve()
        } else {
            modificationProcess.revert()
            await Dialogs.info({headline: "Error Importing Midi-File", message: String(error)})
        }
        console.debug("finished import.")
        dialog.terminate()
    }
}