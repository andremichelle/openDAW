import {beforeAll, describe, expect, it, vi} from "vitest"
import dubTechno from "./fixtures/dub-techno.json"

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

    it("reads the dub techno tutorial as it is written", () => {
        expect(modules.TutorialFile.parse(dubTechno)).toEqual(dubTechno)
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
        ["a name that is taken", tutorialOf(synth, synth), "already taken"]
    ])("refuses %s", (_, json, message) => {
        expect(() => modules.TutorialFile.parse(json)).toThrow(message)
    })
})
