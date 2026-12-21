import {describe, expect, it} from "vitest"
import {ControlType} from "./ControlType"
import {MidiFile} from "./MidiFile"

const varLen = (value: number): Array<number> => {
    const bytes: Array<number> = [value & 0x7f]
    for (let rest = value >> 7; rest > 0; rest >>= 7) {
        bytes.unshift((rest & 0x7f) | 0x80)
    }
    return bytes
}

const event = (delta: number, ...data: Array<number>): Array<number> => [...varLen(delta), ...data]
const endOfTrack = event(0, 0xff, 0x2f, 0x00)

const midiFile = (...tracks: Array<Array<number>>): ArrayBuffer => {
    const bytes: Array<number> = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, tracks.length >> 8, tracks.length & 0xff, 0, 96]
    tracks.forEach(track => {
        const length = track.length
        bytes.push(0x4d, 0x54, 0x72, 0x6b,
            (length >>> 24) & 0xff, (length >>> 16) & 0xff, (length >>> 8) & 0xff, length & 0xff, ...track)
    })
    return Uint8Array.from(bytes).buffer
}

describe("Standard MIDI File SysEx", () => {
    it("keeps the ticks of notes after a SysEx message that contains the terminating F7", () => {
        const file = MidiFile.decoder(midiFile([
            ...event(0, 0x90, 60, 100),
            ...event(96, 0x80, 60, 0),
            ...event(0, 0xf0, 0x04, 0x43, 0x10, 0x4c, 0xf7),
            ...event(0, 0x90, 62, 100),
            ...event(96, 0x80, 62, 0),
            ...endOfTrack
        ])).decode()
        const [[, events]] = Array.from(file.tracks[0].controlEvents)
        expect(events.map(event => [event.ticks, event.type, event.param0, event.param1])).toEqual([
            [0, ControlType.NOTE_ON, 60, 100],
            [96, ControlType.NOTE_OFF, 60, 0],
            [96, ControlType.NOTE_ON, 62, 100],
            [192, ControlType.NOTE_OFF, 62, 0]
        ])
    })

    it("accepts multiple SysEx messages in one track", () => {
        const file = MidiFile.decoder(midiFile([
            ...event(0, 0x90, 60, 100),
            ...event(48, 0x80, 60, 0),
            ...event(0, 0xf0, 0x04, 0x43, 0x10, 0x4c, 0xf7),
            ...event(48, 0x90, 62, 100),
            ...event(0, 0xf0, 0x04, 0x43, 0x10, 0x4c, 0xf7),
            ...event(48, 0x80, 62, 0),
            ...event(0, 0xf0, 0x04, 0x43, 0x10, 0x4c, 0xf7),
            ...endOfTrack
        ])).decode()
        const [[, events]] = Array.from(file.tracks[0].controlEvents)
        expect(events.map(event => event.ticks)).toEqual([0, 48, 96, 144])
    })

    it("skips a SysEx message that continues in an F7 event", () => {
        const file = MidiFile.decoder(midiFile([
            ...event(0, 0x90, 60, 100),
            ...event(24, 0xf0, 0x03, 0x7e, 0x7f, 0x09),
            ...event(0, 0xf7, 0x02, 0x01, 0xf7),
            ...event(24, 0x80, 60, 0),
            ...endOfTrack
        ])).decode()
        const [[, events]] = Array.from(file.tracks[0].controlEvents)
        expect(events.map(event => event.ticks)).toEqual([0, 48])
    })

    it("skips an F7 escape event with raw bytes", () => {
        const file = MidiFile.decoder(midiFile([
            ...event(0, 0xf7, 0x03, 0xf3, 0x01, 0x02),
            ...event(0, 0x90, 60, 100),
            ...event(96, 0x80, 60, 0),
            ...endOfTrack
        ])).decode()
        const [[, events]] = Array.from(file.tracks[0].controlEvents)
        expect(events.map(event => event.ticks)).toEqual([0, 96])
    })

    it("rejects a truncated SysEx message", () => {
        const data = midiFile([
            ...event(0, 0xf0, 0x10, 0x43, 0x10),
            ...endOfTrack
        ])
        expect(() => MidiFile.decoder(data).decode()).toThrow("Truncated SysEx message")
    })

    it("rejects a System Common status byte", () => {
        const data = midiFile([
            ...event(0, 0xf1, 0x00),
            ...endOfTrack
        ])
        expect(() => MidiFile.decoder(data).decode()).toThrow("Invalid SysEx status")
    })
})
