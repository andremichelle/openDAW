import {afterEach, describe, expect, it, vi} from "vitest"
import {DefaultObservableValue, Option, Terminable, UUID} from "@opendaw/lib-std"
import {MidiData} from "@opendaw/lib-midi"
import {NoteSignal} from "@opendaw/studio-adapters"
import type {Capture, Project} from "@opendaw/studio-core"

vi.stubGlobal("AudioWorkletNode", class {})
const {BrowserMidiInput, CaptureMidi, MidiDevices} = await import("@opendaw/studio-core")
const {DeviceMidiKeys} = await import("./DeviceMidiKeys")

const {softwareMIDIInput: keyboard} = MidiDevices
const picked = UUID.generate()
const running: Array<Terminable> = []

const midiCapture = (channel: number): Capture => Object.create(CaptureMidi.prototype, {
    deviceId: {value: new DefaultObservableValue(Option.None)},
    captureBox: {value: {channel: new DefaultObservableValue(channel)}}
})

const setup = (channel: number = -1) => {
    const heard: Array<string> = []
    const armed: Array<number> = []
    const isRecording = new DefaultObservableValue(false)
    const isCountingIn = new DefaultObservableValue(false)
    const project = {
        captureDevices: {get: () => Option.wrap(midiCapture(channel))},
        engine: {
            isRecording, isCountingIn,
            noteSignal: (signal: NoteSignal) => heard.push(`${signal.type} ${signal.pitch} ${UUID.equals(signal.uuid, picked)}`)
        }
    } as unknown as Project
    running.push(BrowserMidiInput.instance.subscribe(Option.None,
        ({data}) => {if (MidiData.isNoteOn(data)) {armed.push(MidiData.readPitch(data))}}))
    const keys = DeviceMidiKeys.play(project, picked)
    running.push(keys)
    return {heard, armed, isRecording, isCountingIn, keys}
}

describe("DeviceMidiKeys", () => {
    afterEach(() => {
        running.splice(0).forEach(terminable => terminable.terminate())
        keyboard.channel = 0
        keyboard.releaseAllNotes()
    })

    it("plays the picked device and no armed track", () => {
        const {heard, armed} = setup()
        keyboard.sendNoteOn(60)
        keyboard.sendNoteOff(60)
        expect(heard).toEqual(["note-on 60 true", "note-off 60 true"])
        expect(armed).toEqual([])
    })

    it("releases held keys when it ends and gives the keyboard back", () => {
        const {heard, armed, keys} = setup()
        keyboard.sendNoteOn(60)
        keyboard.sendNoteOn(64)
        keys.terminate()
        expect(heard.slice(2)).toEqual(["note-off 60 true", "note-off 64 true"])
        keyboard.sendNoteOff(60)
        keyboard.sendNoteOn(67)
        expect(heard.length).toBe(4)
        expect(armed).toEqual([67])
    })

    it("follows the channel of the track", () => {
        const {heard} = setup(3)
        keyboard.sendNoteOn(60)
        keyboard.sendNoteOff(60)
        expect(heard).toEqual([])
        keyboard.channel = 3
        keyboard.sendNoteOn(62)
        expect(heard).toEqual(["note-on 62 true"])
    })

    it("leaves the keyboard to the armed tracks while counting in and recording", () => {
        const {heard, armed, isRecording, isCountingIn} = setup()
        keyboard.sendNoteOn(60)
        isCountingIn.setValue(true)
        expect(heard).toEqual(["note-on 60 true", "note-off 60 true"])
        keyboard.sendNoteOn(62)
        isRecording.setValue(true)
        isCountingIn.setValue(false)
        keyboard.sendNoteOn(64)
        expect(armed).toEqual([62, 64])
        isRecording.setValue(false)
        keyboard.sendNoteOn(65)
        expect(armed).toEqual([62, 64])
        expect(heard.slice(2)).toEqual(["note-on 65 true"])
    })
})
