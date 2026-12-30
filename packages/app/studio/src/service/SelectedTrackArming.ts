import {isAbsent, isInstanceOf, MutableObservableOption, Terminable, Terminator, UUID} from "@opendaw/lib-std"
import {CaptureMidi, Project, StudioPreferences} from "@opendaw/studio-core"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {TrackGrouping} from "@/ui/timeline/tracks/audio-unit/TrackGrouping"

export namespace SelectedTrackArming {
    // audio tracks are left out, arming one opens the microphone
    const noteCaptures = ({captureDevices}: Project): ReadonlyArray<CaptureMidi> =>
        captureDevices.allCaptures().filter(capture => isInstanceOf(capture, CaptureMidi))

    const arm = (project: Project, {address: {uuid}}: AudioUnitBox): void => {
        if (project.audioUnitFreeze.isFrozenUuid(uuid)) {return}
        const captures = noteCaptures(project)
        const subject = captures.find(capture => UUID.equals(capture.uuid, uuid))
        if (isAbsent(subject)) {return}
        captures.filter(capture => capture !== subject).forEach(capture => capture.armed.setValue(false))
        subject.armed.setValue(true)
    }

    export const install = (project: Project): Terminable => {
        const terminator = new Terminator()
        const last = new MutableObservableOption<AudioUnitBox>()
        const state = {alive: true}
        const update = (): void => {
            if (!state.alive || !StudioPreferences.settings.editing["arm-selected-track"] || project.isRecording()) {return}
            TrackGrouping.editedTrack(project).ifSome(unit => {
                if (last.contains(unit)) {return}
                last.wrap(unit)
                arm(project, unit)
            })
        }
        const requestUpdate = (): void => queueMicrotask(update)
        if (noteCaptures(project).some(capture => capture.armed.getValue())) {
            last.wrapOption(TrackGrouping.editedTrack(project)) // keeps the arming the project was saved with
        } else {
            update()
        }
        terminator.ownAll(
            project.userEditingManager.audioUnit.subscribe(requestUpdate),
            project.engine.isRecording.subscribe(requestUpdate),
            project.engine.isCountingIn.subscribe(requestUpdate),
            StudioPreferences.subscribe(() => {
                last.clear()
                requestUpdate()
            }, "editing", "arm-selected-track"),
            Terminable.create(() => state.alive = false)
        )
        return terminator
    }
}
