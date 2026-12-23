import {beforeAll, describe, expect, it, vi} from "vitest"
import {Option, Terminable, UUID} from "@opendaw/lib-std"
import type {ProjectEnv} from "@opendaw/studio-core"
import {TutorialAction} from "./Tutorial"
import dubTechno from "./fixtures/dub-techno.json"

const load = async () => {
    vi.stubGlobal("AudioWorkletNode", class {})
    const [{TutorialFile}, {TutorialParameters}] = await Promise.all([import("./TutorialFile"), import("./TutorialParameters")])
    return {TutorialFile, TutorialParameters}
}

const env = {
    audioContext: undefined, audioWorklets: undefined,
    sampleManager: {
        getOrCreate: (uuid: UUID.Bytes) => ({
            get data() {return Option.None}, get peaks() {return Option.None}, get uuid() {return uuid},
            get state() {return {type: "idle"} as const}, invalidate() {}, subscribe: () => Terminable.Empty
        }),
        record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
    },
    soundfontManager: undefined, sampleService: undefined, soundfontService: undefined
} as unknown as ProjectEnv

describe("TutorialParameters", () => {
    let modules: Awaited<ReturnType<typeof load>>
    beforeAll(async () => {modules = await load()})

    const errorOf = (...actions: ReadonlyArray<TutorialAction>): Option<unknown> => modules.TutorialParameters.findError(env,
        modules.TutorialFile.parse({
            version: 1, name: "Test", closing: "Done.",
            chapters: [{headline: "Part", steps: actions.map(action => ({text: "Do it.", action}))}]
        }))

    const synth: TutorialAction = {type: "add-instrument", instrument: "Vaporisateur", as: "synth"}

    it("accepts the published tutorial", () => {
        expect(modules.TutorialParameters.findError(env, modules.TutorialFile.parse(dubTechno)).isEmpty()).toBe(true)
    })

    it("accepts a tutorial without values", () => {
        expect(errorOf(synth).isEmpty()).toBe(true)
        expect(errorOf({type: "listen"}).isEmpty()).toBe(true)
    })

    it("finds a parameter that is gone, on an instrument and on an effect", () => {
        expect(errorOf(synth, {type: "set-value", device: "synth", parameter: "gone", value: 1}).nonEmpty()).toBe(true)
        expect(errorOf(synth, {type: "choose-value", device: "synth", parameter: "oscillators.9.octave", value: 1, choice: "1"}).nonEmpty()).toBe(true)
        const effect: TutorialAction = {type: "add-effect", instrument: "synth", effect: "Delay", as: "delay"}
        expect(errorOf(synth, effect).isEmpty()).toBe(true)
        expect(errorOf(synth, effect, {type: "set-value", device: "delay", parameter: "gone", value: 1}).nonEmpty()).toBe(true)
    })

    it("finds a value the user cannot enter", () => {
        const corrode: TutorialAction = {type: "add-effect", instrument: "synth", effect: "Corrode", as: "corrode"}
        const filter: TutorialAction = {type: "add-midi-effect", instrument: "synth", effect: "NoteFilter", as: "filter"}
        expect(errorOf(synth, corrode, {type: "set-value", device: "corrode", parameter: "frequency", value: 2000})).toEqual(Option.None)
        expect(errorOf(synth, corrode, {type: "set-value", device: "corrode", parameter: "frequency", value: 90_000}).nonEmpty()).toBe(true)
        expect(errorOf(synth, filter, {type: "set-value", device: "filter", parameter: "min", value: 48})).toEqual(Option.None)
        expect(errorOf(synth, {type: "set-volume", track: "synth", value: -6})).toEqual(Option.None)
        expect(errorOf(synth, {type: "set-volume", track: "synth", value: 12}).nonEmpty()).toBe(true)
        const waveform = {type: "choose-value", device: "synth", parameter: "oscillators.0.waveform", choice: "the last"} as const
        expect(errorOf(synth, {...waveform, value: 3})).toEqual(Option.None)
        expect(errorOf(synth, {...waveform, value: 9}).nonEmpty()).toBe(true)
    })

    it("finds a field that is no parameter and a device without parameters by name", () => {
        expect(errorOf(synth, {type: "set-value", device: "synth", parameter: "label", value: 1}).nonEmpty()).toBe(true)
        const pads: TutorialAction = {type: "add-instrument", instrument: "Playfield", as: "pads"}
        expect(errorOf(pads, {type: "set-value", device: "pads", parameter: "gain", value: 1}).nonEmpty()).toBe(true)
    })
})
