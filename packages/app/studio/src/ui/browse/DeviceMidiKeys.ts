import {byte, isInstanceOf, Option, Terminable, Terminator, UUID} from "@opendaw/lib-std"
import {MidiData} from "@opendaw/lib-midi"
import {NoteLifeCycle} from "@opendaw/studio-adapters"
import {BrowserMidiInput, CaptureMidi, Project} from "@opendaw/studio-core"

export namespace DeviceMidiKeys {
    // the MIDI keyboard plays this audio unit instead of the armed tracks, a recording keeps the keyboard
    export const play = ({captureDevices, engine}: Pick<Project, "captureDevices" | "engine">, uuid: UUID.Bytes): Terminable => {
        const terminator = new Terminator()
        const keys = terminator.own(new Terminator())
        const held = new Map<byte, Terminable>()
        const release = (pitch: byte): void => {
            Option.wrap(held.get(pitch)).ifSome(note => note.terminate())
            held.delete(pitch)
        }
        const connect = (): void => {
            keys.terminate()
            if (engine.isRecording.getValue() || engine.isCountingIn.getValue()) {return}
            const capture = captureDevices.get(uuid).unwrapOrNull()
            const deviceId = isInstanceOf(capture, CaptureMidi) ? capture.deviceId.getValue() : Option.None
            const channel = isInstanceOf(capture, CaptureMidi) ? capture.captureBox.channel.getValue() : -1
            keys.ownAll(
                Terminable.create(() => Array.from(held.keys()).forEach(release)),
                BrowserMidiInput.instance.borrow(deviceId, ({data}) => {
                    if (channel >= 0 && MidiData.readChannel(data) !== channel) {return}
                    const pitch = MidiData.readPitch(data)
                    if (MidiData.isNoteOn(data)) {
                        release(pitch)
                        held.set(pitch, NoteLifeCycle.start(signal => engine.noteSignal(signal), uuid, pitch, MidiData.readVelocity(data)))
                    } else if (MidiData.isNoteOff(data)) {
                        release(pitch)
                    }
                })
            )
        }
        terminator.ownAll(
            engine.isRecording.subscribe(connect),
            engine.isCountingIn.subscribe(connect),
            BrowserMidiInput.instance.subscribeDevicesChanged(connect)
        )
        connect()
        return terminator
    }
}
