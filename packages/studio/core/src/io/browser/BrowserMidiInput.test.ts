import {describe, expect, it} from "vitest"
import {Option, Procedure} from "@opendaw/lib-std"
import {MidiData} from "@opendaw/lib-midi"
import {MidiDevices} from "../../midi"
import {MidiInputMessage} from "../MidiInputPort"
import {BrowserMidiInput} from "./BrowserMidiInput"

const {instance} = BrowserMidiInput
const {softwareMIDIInput: keyboard} = MidiDevices

const recorder = () => {
    const heard: Array<string> = []
    const observer: Procedure<MidiInputMessage> = ({data}) => heard.push(`${MidiData.isNoteOn(data) ? "on" : "off"} ${MidiData.readPitch(data)}`)
    return {heard, observer}
}

describe("BrowserMidiInput", () => {
    it("gives every observer every note while nobody borrows the keys", () => {
        const first = recorder()
        const second = recorder()
        const subscriptions = [first, second].map(({observer}) => instance.subscribe(Option.None, observer))
        keyboard.sendNoteOn(60)
        keyboard.sendNoteOff(60)
        expect(first.heard).toEqual(["on 60", "off 60"])
        expect(second.heard).toEqual(["on 60", "off 60"])
        subscriptions.forEach(subscription => subscription.terminate())
    })

    it("starts notes only for the borrower, others still hear a held key go up", () => {
        const armed = recorder()
        const borrower = recorder()
        const subscription = instance.subscribe(Option.None, armed.observer)
        keyboard.sendNoteOn(60)
        const borrowed = instance.borrow(Option.None, borrower.observer)
        keyboard.sendNoteOn(64)
        keyboard.sendNoteOff(60)
        expect(armed.heard).toEqual(["on 60", "off 60"])
        expect(borrower.heard).toEqual(["on 64", "off 60"])
        borrowed.terminate()
        keyboard.sendNoteOff(64)
        keyboard.sendNoteOn(67)
        keyboard.sendNoteOff(67)
        expect(armed.heard).toEqual(["on 60", "off 60", "off 64", "on 67", "off 67"])
        expect(borrower.heard).toEqual(["on 64", "off 60"])
        subscription.terminate()
    })

    it("holds the notes back from observers that subscribe while the keys are borrowed", () => {
        const borrowed = instance.borrow(Option.None, () => {})
        const late = recorder()
        const subscription = instance.subscribe(Option.None, late.observer)
        keyboard.sendNoteOn(60)
        keyboard.sendNoteOff(60)
        expect(late.heard).toEqual(["off 60"])
        borrowed.terminate()
        subscription.terminate()
    })

    it("gives the keys back only once, however often a borrower ends", () => {
        const armed = recorder()
        const subscription = instance.subscribe(Option.None, armed.observer)
        const first = instance.borrow(Option.None, () => {})
        const second = instance.borrow(Option.None, () => {})
        first.terminate()
        first.terminate()
        keyboard.sendNoteOn(60)
        keyboard.sendNoteOff(60)
        expect(armed.heard).toEqual(["off 60"])
        second.terminate()
        keyboard.sendNoteOn(62)
        keyboard.sendNoteOff(62)
        expect(armed.heard).toEqual(["off 60", "on 62", "off 62"])
        subscription.terminate()
    })
})
