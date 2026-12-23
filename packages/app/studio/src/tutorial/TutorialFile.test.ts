import {beforeAll, describe, expect, it, vi} from "vitest"
import dubTechno from "./fixtures/dub-techno.json"
import lydianChords from "./fixtures/lydian-chords.json"

// studio-core extends browser classes when it loads
const load = async () => {
    vi.stubGlobal("AudioWorkletNode", class {})
    return import("./TutorialFile")
}

const tutorialOf = (...actions: ReadonlyArray<unknown>): unknown => ({
    version: 1, name: "Test", closing: "Done.",
    chapters: [{headline: "Part", steps: actions.map(action => ({text: "Step", action}))}]
})

const synth = {type: "add-instrument", instrument: "Vaporisateur", as: "synth"}
const region = {type: "create-region", instrument: "synth", bar: 1, as: "notes"}
const note = {pitch: 60, position: 0, duration: 240}

describe("TutorialFile", () => {
    let modules: Awaited<ReturnType<typeof load>>
    beforeAll(async () => {modules = await load()})

    it.each([dubTechno, lydianChords])("reads '$name' as it is written", json => {
        expect(modules.TutorialFile.parse(json)).toEqual(json)
    })

    it("accepts steps that use what an earlier step made", () => {
        const tutorial = tutorialOf(synth, region, {type: "draw-notes", region: "notes", notes: [note]},
            {type: "set-value", device: "synth", parameter: "oscillators.0.octave", value: -2})
        expect(modules.TutorialFile.parse(tutorial)).toEqual(tutorial)
    })

    it.each([
        ["an unknown version", {...Object(tutorialOf(synth)), version: 2}, "version"],
        ["no chapters", {version: 1, name: "Test", closing: "Done.", chapters: []}, "chapters"],
        ["a chapter without steps", tutorialOf(), "steps"],
        ["an unknown action", tutorialOf({type: "run-script", code: "1"}), "action"],
        ["an unknown field", tutorialOf({...synth, script: "1"}), "script"],
        ["an unknown instrument", tutorialOf({...synth, instrument: "Piano"}), "Unknown instrument"],
        ["an inherited name as instrument", tutorialOf({...synth, instrument: "toString"}), "Unknown instrument"],
        ["an unknown effect", tutorialOf(synth, {type: "add-effect", instrument: "synth", effect: "Magic", as: "magic"}), "Unknown audio effect"],
        ["a note out of range", tutorialOf(synth, region, {type: "draw-notes", region: "notes", notes: [{...note, pitch: 128}]}), "pitch"],
        ["a note without length", tutorialOf(synth, region, {type: "draw-notes", region: "notes", notes: [{...note, duration: 0}]}), "duration"],
        ["bar zero", tutorialOf(synth, {...region, bar: 0}), "bar"],
        ["a name that no earlier step made", tutorialOf(region, synth), "No earlier step makes the instrument"],
        ["a region used as an instrument", tutorialOf(synth, region, {type: "rename", instrument: "notes", name: "Bass"}), "No earlier step makes the instrument"],
        ["a scale the studio does not know", tutorialOf({type: "set-key", root: 0, scale: 1}), "Unknown scale"],
        ["a tempo out of range", tutorialOf({type: "set-tempo", bpm: 10}), "bpm"],
        ["a script in a wrong device", tutorialOf(synth, {type: "add-script", instrument: "synth", effect: "Delay", script: 1, name: "A", as: "a"}), "effect"],
        ["the volume of an effect", tutorialOf(synth, {type: "add-effect", instrument: "synth", effect: "Delay", as: "delay"},
            {type: "set-volume", track: "delay", value: -3}), "No earlier step makes the instrument or sample"],
        ["a name that is taken", tutorialOf(synth, synth), "already taken"],
        ["a second tempo", tutorialOf({type: "set-tempo", bpm: 100}, {type: "listen"}, {type: "set-tempo", bpm: 120}), "tempo to another value"],
        ["a second chord at the same place", tutorialOf({type: "add-chord", bar: 1, degree: 1}, {type: "add-chord", bar: 1, start: 0, degree: 4}), "to another value"],
        ["a second value for a parameter", tutorialOf(synth, {type: "set-value", device: "synth", parameter: "cutoff", value: 500},
            {type: "choose-value", device: "synth", parameter: "cutoff", value: 2000, choice: "2 kHz"}), "to another value"],
        ["a second name", tutorialOf(synth, {type: "rename", instrument: "synth", name: "A"}, {type: "rename", instrument: "synth", name: "B"}), "to another value"]
    ])("refuses %s", (_, json, message) => {
        expect(() => modules.TutorialFile.parse(json)).toThrow(message)
    })
})
