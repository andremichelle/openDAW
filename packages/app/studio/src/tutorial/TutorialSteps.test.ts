import {beforeAll, beforeEach, describe, expect, it, vi} from "vitest"
import {asInstanceOf, Option, Terminable, UUID} from "@opendaw/lib-std"
import {PPQN, TimeBase} from "@opendaw/lib-dsp"
import {
    AudioFileBox, AudioRegionBox, ChordEventBox, SpielwerkDeviceBox, TrackBox, ValueEventCollectionBox, WclapInstrumentBox, WerkstattParameterBox
} from "@opendaw/studio-boxes"
import {InstrumentFactories, ProjectSkeleton} from "@opendaw/studio-adapters"
import type {ProjectEnv} from "@opendaw/studio-core"
import {TutorialAction} from "./Tutorial"
import fourChords from "./fixtures/four-chords.json"
import lydianChords from "./fixtures/lydian-chords.json"

// studio-core extends browser classes when it loads
const load = async () => {
    vi.stubGlobal("AudioWorkletNode", class {})
    const [{Project, EffectFactories}, {TutorialChecks}, {TutorialState}, {TutorialFile}, {TutorialParameters}] = await Promise.all([
        import("@opendaw/studio-core"), import("./TutorialChecks"), import("./TutorialState"), import("./TutorialFile"),
        import("./TutorialParameters")])
    return {Project, EffectFactories, TutorialChecks, TutorialState, TutorialParameters, tutorial: TutorialFile.parse(fourChords), lydian: TutorialFile.parse(lydianChords)}
}

// a Tape track has an audio input
const node = () => ({connect: () => {}, disconnect: () => {}, gain: {value: 1}, pan: {value: 0}})

const env = {
    audioContext: {createGain: node, createStereoPanner: node, createChannelSplitter: node, createChannelMerger: node, sampleRate: 48_000},
    audioWorklets: undefined,
    sampleManager: {
        getOrCreate: (uuid: UUID.Bytes) => ({
            get data() {return Option.None}, get peaks() {return Option.None}, get uuid() {return uuid},
            get state() {return {type: "idle"} as const}, invalidate() {}, subscribe: () => Terminable.Empty
        }),
        record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
    },
    soundfontManager: undefined, sampleService: undefined, soundfontService: undefined
} as unknown as ProjectEnv

const setup = ({Project, EffectFactories, TutorialChecks, TutorialState, tutorial}: Awaited<ReturnType<typeof load>>,
               actions?: ReadonlyArray<TutorialAction>) => {
    const project = Project.fromSkeleton(env, ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: true}))
    const {editing, api, boxGraph, timelineBox: {loopArea, bpm}, timelineBoxAdapter: {chordTrack, keyTrack}} = project
    const state = new TutorialState(project, actions === undefined
        ? tutorial : {...tutorial, chapters: [{headline: "Test", steps: actions.map(action => ({text: "Do it", action}))}]})
    const open = () => state.find(false).unwrapOrUndefined()?.action
    const addChord = (position: number, degree: number, duration: number = PPQN.Bar) => editing.modify(() =>
        ChordEventBox.create(boxGraph, UUID.generate(), box => {
            box.position.setValue(position)
            box.duration.setValue(duration)
            box.degree.setValue(degree)
            box.track.refer(chordTrack.object.events)
        })).unwrap()
    const dropSample = (sample: string, position: number) => editing.modify(() => {
        const uuid = UUID.parse(sample)
        const file = boxGraph.findBox<AudioFileBox>(uuid).unwrapOrElse(() => AudioFileBox.create(boxGraph, uuid))
        const {trackBox} = api.createInstrument(InstrumentFactories.Tape)
        const events = ValueEventCollectionBox.create(boxGraph, UUID.generate())
        return AudioRegionBox.create(boxGraph, UUID.generate(), box => {
            box.regions.refer(trackBox.regions)
            box.file.refer(file)
            box.events.refer(events.owners)
            box.position.setValue(position)
            box.duration.setValue(PPQN.Bar * 4)
            box.loopDuration.setValue(PPQN.Bar * 4)
        })
    }).unwrap()
    // what the studio does when a script is loaded
    const addScript = (instrument: string, name: string, params: ReadonlyArray<string>) => editing.modify(() => {
        const box = api.insertEffect(state.instrument(instrument).midiEffects, EffectFactories.MidiNamed.Spielwerk)
        if (!(box instanceof SpielwerkDeviceBox)) {throw new Error("no script")}
        box.label.setValue(name)
        box.code.setValue([`// @label ${name}`, "// @param bass false", "// @param rate 4 0.25 16 exp"].join("\n"))
        params.forEach((label, index) => WerkstattParameterBox.create(boxGraph, UUID.generate(), param => {
            param.owner.refer(box.parameters)
            param.label.setValue(label)
            param.index.setValue(index)
        }))
        return box
    }).unwrap()
    const perform = (action: TutorialAction): void => {
        switch (action.type) {
            case "add-chord":
                addChord((action.bar - 1) * PPQN.Bar + (action.start ?? 0), action.degree, action.duration)
                break
            case "set-key":
                editing.modify(() => {
                    keyTrack.object.root.setValue(action.root)
                    keyTrack.object.scale.setValue(action.scale)
                })
                break
            case "set-tempo":
                editing.modify(() => bpm.setValue(action.bpm))
                break
            case "set-volume":
                editing.modify(() => state.track(action.track).volume.setValue(action.value))
                break
            case "add-script":
                addScript(action.instrument, action.name, ["bass", "rate"])
                break
            case "add-effect":
                editing.modify(() => {
                    const {audioEffects} = state.instrument(action.instrument)
                    const box = api.insertEffect(audioEffects, EffectFactories.AudioNamed[action.effect], audioEffects.pointerHub.incoming().length)
                    if (action.preset !== undefined) {box.label.setValue(action.preset)}
                })
                break
            case "add-instrument":
                editing.modify(() => api.createAnyInstrument(InstrumentFactories.Named[action.instrument]))
                break
            case "add-plugin":
                editing.modify(() => {
                    const {instrumentBox} = api.createInstrument(InstrumentFactories.Wclap)
                    if (instrumentBox instanceof WclapInstrumentBox) {instrumentBox.clapId.setValue(action.plugin)}
                })
                break
            case "add-midi-effect":
                editing.modify(() => api.insertEffect(state.instrument(action.instrument).midiEffects, EffectFactories.MidiNamed[action.effect]))
                break
            case "choose-menu":
                editing.modify(() => TutorialChecks.menuFieldOf(state.device(action.device), action.field).setValue(action.value))
                break
            case "set-value":
            case "choose-value": {
                const parameter = TutorialChecks.parameterOf(project, state.device(action.device), action.parameter)
                editing.modify(() => parameter.setValue(typeof parameter.getValue() === "boolean" ? action.value === 1 : action.value))
                break
            }
            case "place-sample":
                dropSample(action.sample, (action.bar - 1) * PPQN.Bar)
                break
            case "region-length":
                editing.modify(() => state.sample(action.region).unwrap().region.duration.setValue(action.bars * PPQN.Bar))
                break
            case "loop-on":
                editing.modify(() => loopArea.enabled.setValue(true))
                break
            case "loop-bars":
                editing.modify(() => loopArea.to.setValue(action.bars * PPQN.Bar))
                break
            case "listen":
                state.find(false).ifSome(position => state.markConfirmed(position))
                break
            case "choose-sound": {
                const {pluginState} = asInstanceOf(state.device(action.device), WclapInstrumentBox)
                const save = (sound: string) => editing.modify(() =>
                    pluginState.setValue(new Int8Array(new TextEncoder().encode(`\0${sound}\0Author\0`))))
                save(`${action.sound}0`)
                expect(open()).toBe(action)
                save(action.sound)
                break
            }
            default:
                throw new Error(action.type)
        }
    }
    const performUntil = (type: TutorialAction["type"]): void => {
        for (const action of tutorial.chapters.flatMap(({steps}) => steps.map(({action}) => action))) {
            expect(open()).toBe(action)
            if (action.type === type) {return}
            perform(action)
        }
    }
    return {project, state, tutorial, open, addChord, addScript, dropSample, perform, performUntil}
}

describe("TutorialSteps", () => {
    let modules: Awaited<ReturnType<typeof load>>
    let context: { current: ReturnType<typeof setup> }
    beforeAll(async () => {modules = await load()})
    beforeEach(() => {context = {current: setup(modules)}})

    it("finds every device, parameter and field in this studio", () => {
        expect(modules.TutorialParameters.findError(env, modules.tutorial).isEmpty()).toBe(true)
    })

    it("plays through to the end, one step for each thing done", () => {
        const {project, tutorial, open, perform} = context.current
        tutorial.chapters.flatMap(({steps}) => steps.map(({action}) => action)).forEach(action => {
            expect(open()).toBe(action)
            perform(action)
        })
        expect(open()).toBeUndefined()
        expect(modules.TutorialState.missingIn(project, tutorial).isEmpty()).toBe(true)
    })

    it("wants a plain chord with the right step that fills its bar", () => {
        const {project: {editing}, open, addChord} = context.current
        const chord = addChord(0, 2)
        expect(open()).toMatchObject({bar: 1, degree: 1})
        editing.modify(() => chord.degree.setValue(1))
        expect(open()).toMatchObject({bar: 2})
        editing.modify(() => chord.inversion.setValue(1))
        expect(open()).toMatchObject({bar: 1})
        editing.modify(() => {
            chord.inversion.setValue(0)
            chord.duration.setValue(PPQN.Bar / 2)
        })
        expect(open()).toMatchObject({bar: 1})
    })

    const lydianActions = () => modules.lydian.chapters.flatMap(({steps}) => steps.map(({action}) => action))

    it("plays through a tutorial with a key, a tempo, scripts, a preset and the sound of a plugin", () => {
        const {project, open, perform} = setup(modules, lydianActions())
        expect(modules.TutorialParameters.findError(env, modules.lydian).isEmpty()).toBe(true)
        lydianActions().forEach(action => {
            expect(open()).toBe(action)
            perform(action)
        })
        expect(open()).toBeUndefined()
        expect(modules.TutorialState.missingIn(project, modules.lydian).isEmpty()).toBe(true)
    })

    it("wants a chord to be as long as the step says", () => {
        const first: TutorialAction = {type: "add-chord", bar: 1, degree: 1, start: 0, duration: 3360}
        const second: TutorialAction = {type: "add-chord", bar: 1, degree: 5, start: 3360, duration: 480}
        const {project: {editing}, open, addChord} = setup(modules, [first, second])
        const chord = addChord(0, 1)
        expect(open()).toBe(first)
        editing.modify(() => chord.duration.setValue(3360))
        expect(open()).toBe(second)
        addChord(3360, 5, 480)
        expect(open()).toBeUndefined()
        editing.modify(() => chord.duration.setValue(2880))
        expect(open()).toBe(first)
    })

    it("does not take another script or preset", () => {
        const script: TutorialAction = {type: "add-script", instrument: "synth", effect: "Spielwerk", script: 5, name: "Chord-Bass", as: "script"}
        const preset: TutorialAction = {type: "add-effect", instrument: "synth", effect: "DattorroReverb", preset: "Large Plate", as: "plate"}
        const synth: TutorialAction = {type: "add-instrument", instrument: "Vaporisateur", as: "synth"}
        const {state, open, addScript, perform} = setup(modules, [synth, script, preset])
        perform(synth)
        expect(open()).toBe(script)
        addScript("synth", "Other", [])
        expect(open()).toBe(script)
        expect(state.strayEffect("synth", "midi").nonEmpty()).toBe(true)
        perform(script)
        expect(open()).toBe(preset)
        perform({...preset, preset: "Small Room"})
        expect(open()).toBe(preset)
        perform(preset)
        expect(open()).toBeUndefined()
    })

    it("sets the volume of a sample's track", () => {
        const drums: TutorialAction = {type: "place-sample", sample: "f494a323-cc1b-c94e-f38d-1a6b5815f0a3", name: "Drums", bar: 1, as: "drums"}
        const volume: TutorialAction = {type: "set-volume", track: "drums", value: -6}
        const {open, perform} = setup(modules, [drums, volume])
        perform(drums)
        expect(open()).toBe(volume)
        perform(volume)
        expect(open()).toBeUndefined()
    })

    it("reads the saved state of a plugin once, and again after a change", () => {
        const {project: {editing, api}} = context.current
        const box = editing.modify(() => {
            const {instrumentBox} = api.createInstrument(InstrumentFactories.Wclap)
            if (!(instrumentBox instanceof WclapInstrumentBox)) {throw new Error("no plugin")}
            return instrumentBox
        }).unwrap()
        const save = (name: string) => editing.modify(() =>
            box.pluginState.setValue(new Int8Array(new TextEncoder().encode(JSON.stringify({name})))))
        save("Strings 10")
        const decode = vi.spyOn(TextDecoder.prototype, "decode")
        const {hasSound} = modules.TutorialChecks
        expect(hasSound(box, "Strings 1")).toBe(false)
        expect(hasSound(box, "Strings 10")).toBe(true)
        expect(decode).toHaveBeenCalledTimes(1)
        save("Strings 1")
        expect(hasSound(box, "Strings 1")).toBe(true)
        expect(decode).toHaveBeenCalledTimes(2)
        decode.mockRestore()
    })

    it("does not take another plugin", () => {
        const {project: {editing, api}, state, open, performUntil} = context.current
        performUntil("add-plugin")
        editing.modify(() => {
            const {instrumentBox} = api.createInstrument(InstrumentFactories.Wclap)
            if (instrumentBox instanceof WclapInstrumentBox) {instrumentBox.clapId.setValue("other")}
        })
        expect(open()?.type).toBe("add-plugin")
        expect(state.strayInstrument().nonEmpty()).toBe(true)
    })

    it("follows a sample dropped on the wrong bar, and does not call its track a stray", () => {
        const {project: {editing}, state, open, dropSample, performUntil} = context.current
        performUntil("place-sample")
        const region = dropSample("f494a323-cc1b-c94e-f38d-1a6b5815f0a3", PPQN.Bar)
        expect(open()?.type).toBe("place-sample")
        expect(state.sample("drums").unwrap().region).toBe(region)
        expect(state.strayInstrument().isEmpty()).toBe(true)
        editing.modify(() => region.position.setValue(0))
        expect(open()?.type).toBe("add-plugin")
        editing.modify(() => region.delete())
        expect(open()?.type).toBe("place-sample")
    })

    it("names a track with another sample as not needed", () => {
        const {state, open, dropSample, performUntil} = context.current
        performUntil("place-sample")
        dropSample("11111111-1111-4111-8111-111111111111", 0)
        expect(open()?.type).toBe("place-sample")
        expect(state.strayInstrument().nonEmpty()).toBe(true)
    })

    it("notices that the repeated part was dragged instead of the length", () => {
        const {project: {editing}, state, open, performUntil} = context.current
        performUntil("region-length")
        const {region} = state.sample("drums").unwrap()
        editing.modify(() => {
            region.duration.setValue(PPQN.Bar * 8)
            region.loopDuration.setValue(PPQN.Bar * 8)
        })
        expect(open()?.type).toBe("region-length")
        editing.undo()
        editing.modify(() => region.duration.setValue(PPQN.Bar * 8))
        expect(open()?.type).toBe("listen")
    })

    it("keeps the length step of a note region open when its loop was dragged", () => {
        const {project: {editing, api}, state, open, perform} = setup(modules, [
            {type: "add-instrument", instrument: "Vaporisateur", as: "synth"},
            {type: "create-region", instrument: "synth", bar: 1, as: "line"},
            {type: "region-length", region: "line", bars: 4}])
        perform({type: "add-instrument", instrument: "Vaporisateur", as: "synth"})
        expect(open()?.type).toBe("create-region")
        const trackBox = state.instrument("synth").tracks.pointerHub.incoming()[0].box
        if (!(trackBox instanceof TrackBox)) {throw new Error("no track")}
        const region = editing.modify(() => api.createNoteRegion({trackBox, position: 0, duration: PPQN.Bar})).unwrap()
        expect(open()?.type).toBe("region-length")
        editing.modify(() => {
            region.duration.setValue(PPQN.Bar * 4)
            region.loopDuration.setValue(PPQN.Bar * 4)
        })
        expect(open()?.type).toBe("region-length")
        expect(state.isLoopIntact("line")).toBe(false)
        editing.modify(() => region.loopDuration.setValue(PPQN.Bar))
        expect(open()).toBeUndefined()
    })

    it("measures a sample without a tempo in bars", () => {
        const {project: {editing}, state, open, dropSample} = setup(modules, [
            {type: "place-sample", sample: "f494a323-cc1b-c94e-f38d-1a6b5815f0a3", name: "Texture", bar: 1, as: "texture"},
            {type: "region-length", region: "texture", bars: 8}])
        const region = dropSample("f494a323-cc1b-c94e-f38d-1a6b5815f0a3", 0)
        editing.modify(() => {
            region.timeBase.setValue(TimeBase.Seconds)
            region.duration.setValue(8)
            region.loopDuration.setValue(8)
        })
        expect(open()?.type).toBe("region-length")
        expect(state.sample("texture").nonEmpty()).toBe(true)
        // eight bars at 120 bpm
        editing.modify(() => region.duration.setValue(16))
        expect(open()).toBeUndefined()
    })

    it("wants the note effects in the order of the tutorial", () => {
        const {project: {editing, api}, state, open, performUntil, perform} = context.current
        performUntil("add-midi-effect")
        perform({type: "add-midi-effect", instrument: "piano", effect: "Arpeggio", as: "arpeggio"})
        performRest()
        editing.modify(() => api.insertEffect(state.instrument("piano").midiEffects, modules.EffectFactories.MidiNamed.Pitch, 0))
        const action = open()
        expect(action).toMatchObject({type: "add-midi-effect", as: "pitch"})
        if (action?.type !== "add-midi-effect") {return}
        expect(state.misorderedBefore(action).unwrap()).toBe(state.device("arpeggio"))

        function performRest(): void {
            for (let next = open(); next?.type !== "add-midi-effect" && next !== undefined; next = open()) {perform(next)}
        }
    })
})
