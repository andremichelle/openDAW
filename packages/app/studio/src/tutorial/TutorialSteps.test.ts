import {readFileSync} from "node:fs"
import * as path from "node:path"
import {beforeAll, beforeEach, describe, expect, it, vi} from "vitest"
import {asInstanceOf, Option, StringMapping, Terminable, UUID, ValueMapping} from "@opendaw/lib-std"
import {PPQN, TimeBase} from "@opendaw/lib-dsp"
import {
    AudioFileBox, AudioRegionBox, ChordEventBox, SpielwerkDeviceBox, TrackBox, ValueEventCollectionBox, WclapInstrumentBox, WerkstattParameterBox
} from "@opendaw/studio-boxes"
import {AutomatableParameterFieldAdapter, InstrumentFactories, ProjectSkeleton} from "@opendaw/studio-adapters"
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
            case "create-region": {
                const trackBox = asInstanceOf(state.instrument(action.instrument).tracks.pointerHub.incoming()[0].box, TrackBox)
                editing.modify(() => api.createNoteRegion({trackBox, position: (action.bar - 1) * PPQN.Bar, duration: PPQN.Bar}))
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

    const synth: TutorialAction = {type: "add-instrument", instrument: "Vaporisateur", as: "synth"}

    it("keeps the order of the audio and the note effects apart", () => {
        const delay: TutorialAction = {type: "add-effect", instrument: "synth", effect: "Delay", as: "delay"}
        const werkstatt: TutorialAction = {type: "add-script", instrument: "synth", effect: "Werkstatt", script: 6, name: "Dust", as: "dust"}
        const spielwerk: TutorialAction = {type: "add-script", instrument: "synth", effect: "Spielwerk", script: 5, name: "Bass", as: "bass"}
        const {project: {editing, api}, state, open, addScript, perform} = setup(modules, [synth, delay, werkstatt, spielwerk])
        const {EffectFactories} = modules
        perform(synth)
        expect(open()).toBe(delay)
        perform(delay)
        expect(open()).toBe(werkstatt)
        const {audioEffects} = state.instrument("synth")
        const box = editing.modify(() => {
            const box = api.insertEffect(audioEffects, EffectFactories.AudioNamed.Werkstatt, 0)
            box.label.setValue("Dust")
            return box
        }).unwrap()
        expect(open()).toBe(werkstatt)
        if (werkstatt.type !== "add-script") {return}
        expect(state.misorderedBefore(werkstatt).unwrap()).toBe(state.device("delay"))
        editing.modify(() => {
            state.device("delay").index.setValue(0)
            box.index.setValue(1)
        })
        expect(open()).toBe(spielwerk)
        addScript("synth", "Bass", [])
        expect(open()).toBeUndefined()
    })

    it("leaves the effects alone that a preset brought along", () => {
        const rack: TutorialAction = {type: "add-instrument", instrument: "Vaporisateur", preset: "Rack", as: "synth"}
        const delay: TutorialAction = {type: "add-effect", instrument: "synth", effect: "Delay", as: "delay"}
        const {project: {editing, api}, state, open} = setup(modules, [rack, delay])
        const {EffectFactories} = modules
        const unit = editing.modify(() => {
            const {audioUnitBox, instrumentBox} = api.createInstrument(InstrumentFactories.Vaporisateur)
            instrumentBox.label.setValue("Rack")
            api.insertEffect(audioUnitBox.audioEffects, EffectFactories.AudioNamed.Compressor)
            return audioUnitBox
        }).unwrap()
        expect(open()).toBe(delay)
        expect(state.strayEffect("synth", "audio").isEmpty()).toBe(true)
        const stray = editing.modify(() => api.insertEffect(unit.audioEffects, EffectFactories.AudioNamed.Gate, 1)).unwrap()
        expect(state.strayEffect("synth", "audio").unwrap()).toBe(stray)
    })

    it("takes an effect the user added before the step of its instrument was up", () => {
        const tempo: TutorialAction = {type: "set-tempo", bpm: 96}
        const rack: TutorialAction = {type: "add-instrument", instrument: "Vaporisateur", preset: "Rack", as: "synth"}
        const delay: TutorialAction = {type: "add-effect", instrument: "synth", effect: "Delay", as: "delay"}
        const {project: {editing, api, timelineBox}, state, open} = setup(modules, [tempo, rack, delay])
        const {EffectFactories} = modules
        const unit = editing.modify(() => {
            const {audioUnitBox, instrumentBox} = api.createInstrument(InstrumentFactories.Vaporisateur)
            instrumentBox.label.setValue("Rack")
            api.insertEffect(audioUnitBox.audioEffects, EffectFactories.AudioNamed.Compressor)
            return audioUnitBox
        }).unwrap()
        expect(open()).toBe(tempo)
        const added = editing.modify(() => api.insertEffect(unit.audioEffects, EffectFactories.AudioNamed.Delay, 1)).unwrap()
        expect(open()).toBe(tempo)
        editing.modify(() => timelineBox.bpm.setValue(96))
        expect(open()).toBeUndefined()
        expect(state.device("delay")).toBe(added)
        expect(state.strayEffect("synth", "audio").isEmpty()).toBe(true)
    })

    it("does not take the region of an earlier step for a misplaced one", () => {
        const late: TutorialAction = {type: "create-region", instrument: "synth", bar: 17, as: "late"}
        const early: TutorialAction = {type: "create-region", instrument: "synth", bar: 2, as: "early"}
        const {state, open, perform} = setup(modules, [synth, late, early])
        perform(synth)
        expect(open()).toBe(late)
        perform({...late, bar: 5})
        expect(open()).toBe(late)
        expect(state.strayRegions("synth", "late")).toHaveLength(1)
        perform(late)
        expect(open()).toBe(early)
        expect(state.strayRegions("synth", "early")).toHaveLength(1)
        expect(state.strayRegions("synth", "early")).not.toContain(state.region("late"))
        perform(early)
        expect(open()).toBeUndefined()
    })

    it("knows the effects of a preset that is loaded into a plain instrument later", () => {
        const rack: TutorialAction = {type: "add-instrument", instrument: "Vaporisateur", preset: "Rack", as: "synth"}
        const delay: TutorialAction = {type: "add-effect", instrument: "synth", effect: "Delay", as: "delay"}
        const {project: {editing, api}, state, open} = setup(modules, [rack, delay])
        const {audioUnitBox, instrumentBox} = editing.modify(() => api.createInstrument(InstrumentFactories.Vaporisateur)).unwrap()
        expect(open()).toBe(rack)
        editing.modify(() => {
            instrumentBox.label.setValue("Rack")
            api.insertEffect(audioUnitBox.audioEffects, modules.EffectFactories.AudioNamed.Delay)
        })
        expect(open()).toBe(delay)
        expect(state.strayEffect("synth", "audio").isEmpty()).toBe(true)
    })

    it("finds the added effect of a finished project in front of the preset's own", () => {
        const rack: TutorialAction = {type: "add-instrument", instrument: "Vaporisateur", preset: "Rack", as: "synth"}
        const delay: TutorialAction = {type: "add-effect", instrument: "synth", effect: "Delay", as: "delay"}
        const feedback: TutorialAction = {type: "set-value", device: "delay", parameter: "feedback", value: 0.4}
        const {project, tutorial} = setup(modules, [rack, delay, feedback])
        const {TutorialChecks, TutorialState, EffectFactories} = modules
        const added = project.editing.modify(() => {
            const {audioUnitBox: {audioEffects}, instrumentBox} = project.api.createInstrument(InstrumentFactories.Vaporisateur)
            instrumentBox.label.setValue("Rack")
            project.api.insertEffect(audioEffects, EffectFactories.AudioNamed.Delay)
            return project.api.insertEffect(audioEffects, EffectFactories.AudioNamed.Delay, 0)
        }).unwrap()
        const steps = [rack, delay, feedback].map(action => ({text: "Do it", action}))
        const missing = () => TutorialState.missingIn(project, {...tutorial, chapters: [{headline: "Test", steps}]})
        expect(missing().map(({action}) => action).unwrapOrUndefined()).toBe(feedback)
        const parameter = TutorialChecks.parameterOf(project, added, "feedback")
        project.editing.modify(() => parameter.setValue(0.4))
        expect(missing().isEmpty()).toBe(true)
    })

    it("waits at a parameter the script no longer has", () => {
        const depth: TutorialAction = {type: "set-value", device: "script", parameter: "depth", value: 1}
        const script: TutorialAction = {type: "add-script", instrument: "synth", effect: "Spielwerk", script: 5, name: "Bass", as: "script"}
        const {project, state, open, perform} = setup(modules, [synth, script, depth])
        perform(synth)
        open()
        perform(script)
        expect(open()).toBe(depth)
        expect(modules.TutorialChecks.findParameter(project, state.device("script"), "depth").isEmpty()).toBe(true)
        expect(modules.TutorialChecks.findParameter(project, state.device("script"), "rate").nonEmpty()).toBe(true)
    })

    it("knows a switch by its two labels", () => {
        const mode = {current: false}
        const stringMapping = StringMapping.values("", [false, true], ["Mono", "Poly"])
        const parameter = {
            valueMapping: ValueMapping.bool, stringMapping,
            getValue: () => mode.current, getPrintValue: () => stringMapping.x(mode.current)
        } as unknown as AutomatableParameterFieldAdapter
        const {isValue, isReachable, entryOf} = modules.TutorialChecks
        expect([isValue(parameter, 0), isValue(parameter, 1)]).toEqual([true, false])
        mode.current = true
        expect([isValue(parameter, 0), isValue(parameter, 1)]).toEqual([false, true])
        expect([entryOf(parameter, 0), entryOf(parameter, 1)]).toEqual(["Mono", "Poly"])
        expect([0, 1, 2].map(value => isReachable(parameter, value))).toEqual([true, true, false])
    })

    it("tells a plain effect from the same one with a preset in a finished project", () => {
        const plain: TutorialAction = {type: "add-effect", instrument: "synth", effect: "Delay", as: "plain"}
        const dub: TutorialAction = {type: "add-effect", instrument: "synth", effect: "Delay", preset: "Dub", as: "dub"}
        const {project, tutorial, open, perform} = setup(modules, [synth, plain, dub])
        perform(synth)
        open()
        perform(plain)
        open()
        perform(dub)
        expect(open()).toBeUndefined()
        const steps = [synth, plain, dub].map(action => ({text: "Do it", action}))
        expect(modules.TutorialState.missingIn(project, {...tutorial, chapters: [{headline: "Test", steps}]}).isEmpty()).toBe(true)
    })

    it("does not take an effect of the preset for the one the user adds", () => {
        const rack: TutorialAction = {type: "add-instrument", instrument: "Vaporisateur", preset: "Rack", as: "synth"}
        const delay: TutorialAction = {type: "add-effect", instrument: "synth", effect: "Delay", as: "delay"}
        const {project, tutorial, state, open, perform} = setup(modules, [rack, delay])
        project.editing.modify(() => {
            const {audioUnitBox, instrumentBox} = project.api.createInstrument(InstrumentFactories.Vaporisateur)
            instrumentBox.label.setValue("Rack")
            project.api.insertEffect(audioUnitBox.audioEffects, modules.EffectFactories.AudioNamed.Delay)
        })
        expect(open()).toBe(delay)
        const [brought] = modules.TutorialChecks.effectsOf(state.instrument("synth"))
        perform(delay)
        expect(open()).toBeUndefined()
        expect(state.device("delay")).not.toBe(brought)
        const feedback: TutorialAction = {type: "set-value", device: "delay", parameter: "feedback", value: 0.4}
        const parameter = modules.TutorialChecks.parameterOf(project, state.device("delay"), "feedback")
        project.editing.modify(() => parameter.setValue(0.4))
        const steps = [rack, delay, feedback].map(action => ({text: "Do it", action}))
        expect(modules.TutorialState.missingIn(project, {...tutorial, chapters: [{headline: "Test", steps}]}).isEmpty()).toBe(true)
    })

    it("tells a value from one with another unit, and names the unit where it has to be typed", () => {
        const corrode: TutorialAction = {type: "add-effect", instrument: "synth", effect: "Corrode", as: "corrode"}
        const {project, state, open, perform} = setup(modules, [synth, corrode])
        const {TutorialChecks} = modules
        perform(synth)
        expect(open()).toBe(corrode)
        perform(corrode)
        expect(open()).toBeUndefined()
        const parameter = TutorialChecks.parameterOf(project, state.device("corrode"), "frequency")
        project.editing.modify(() => parameter.setValue(100))
        expect(TutorialChecks.entryOf(parameter, 200)).toBe("200")
        expect(TutorialChecks.entryOf(parameter, 2000)).toBe("2 kHz")
        project.editing.modify(() => parameter.setPrintValue(TutorialChecks.entryOf(parameter, 2000)))
        expect(TutorialChecks.isValue(parameter, 2000)).toBe(true)
        expect(TutorialChecks.entryOf(parameter, 3000)).toBe("3")
        const rate = TutorialChecks.parameterOf(project, state.device("synth"), "lfo.rate")
        project.editing.modify(() => rate.setValue(0.005))
        expect(TutorialChecks.isValue(rate, 5)).toBe(false)
        expect(TutorialChecks.entryOf(rate, 5)).toBe("5 Hz")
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

    const loadOdplugs = async () => {
        const {PluginCatalogue, PluginManifests} = await import("@opendaw/studio-adapters")
        const {SchemaRegistry} = await import("@opendaw/lib-box")
        const {PluginFactories} = await import("@opendaw/studio-core")
        const template = readFileSync(path.resolve(__dirname, "../../../../studio/plugin-kit/template/schema.json"), "utf8")
        return (id: string, name: string) => {
            const [schema] = JSON.parse(template.replaceAll("__ID__", id).replaceAll("__KEY__", "Piano"))
            const {"2": _index, ...fields} = schema.class.fields
            schema.class.fields = {...fields, "1": {...fields["1"], pointerType: "InstrumentHost"}, "2": {type: "string", name: "label"},
                "3": {type: "string", name: "icon"}}
            schema.tags = {type: "device", "device-type": "instrument", content: "notes"}
            const source = {
                id, key: "Piano", version: "1.0.0", kind: "instrument", name, icon: "Piano", brief: "", description: "", manual: "",
                tags: [], boxType: schema.class.name, module: "piano.wasm", schema
            }
            const manifest = PluginManifests.parse(source)
            SchemaRegistry.register(manifest.schema ?? schema)
            PluginCatalogue.add(manifest, source)
            return PluginFactories.instrument(manifest)
        }
    }

    it("takes the odPlug that replaced the plugin, and no other one", async () => {
        const add = await loadOdplugs()
        const {project: {editing, api}, state, open, performUntil} = context.current
        performUntil("add-plugin")
        editing.modify(() => api.createAnyInstrument(add("acme.other", "Other")))
        expect(open()?.type).toBe("add-plugin")
        expect(state.strayInstrument().nonEmpty()).toBe(true)
        editing.modify(() => api.createAnyInstrument(add("opendaw.coopiano", "Coopiano")))
        expect(open()?.type).not.toBe("add-plugin")
    })

    it("takes the preset of the odPlug that replaced the plugin for its sound", async () => {
        const add = await loadOdplugs()
        const {PluginPresets} = await import("@opendaw/studio-adapters")
        const {DeviceSchemaBox} = await import("@opendaw/lib-box")
        const {PluginPresetFiles} = await import("@opendaw/studio-core")
        const {PluginPresetChoice} = await import("@/ui/plugins/PluginPresetChoice")
        const pad: TutorialAction = {type: "add-plugin", plugin: "org.acme.pad", name: "Pad", as: "pad"}
        const strings: TutorialAction = {type: "choose-sound", device: "pad", sound: "Strings 1", hint: "Click \"Open UI\"."}
        const volume: TutorialAction = {type: "set-volume", track: "pad", value: -6}
        const {project, state, open, perform} = setup(modules, [pad, strings, volume])
        const {editing, api} = project
        editing.modify(() => api.createAnyInstrument(add("opendaw.pad", "Pad")))
        expect(open()).toBe(strings)
        const box = asInstanceOf(state.device("pad"), DeviceSchemaBox)
        const parameter = Array.from(PluginPresets.valuesOf(box)).find(([, value]) => typeof value === "number")?.[0] ?? ""
        // "Twin" sounds the same as "Strings 1"
        const file = PluginPresets.parse({presets: [
            {name: "Strings 10", values: {[parameter]: 0.1}}, {name: "Twin", values: {[parameter]: 0.2}},
            {name: "Strings 1", group: "Pad", values: {[parameter]: 0.2}}]})
        const presetFile = vi.spyOn(PluginPresetFiles, "of").mockReturnValue(Option.None)
        expect(open()).toBe(strings)
        presetFile.mockReturnValue(Option.wrap(file))
        const construct = {
            project, adapter: {type: "instrument", box}, box,
            presets: {beforePreset: () => PluginPresetChoice.begin(box), clearCursor: () => {}}
        } as unknown as PluginPresetChoice.Construct
        const choose = (index: number) => PluginPresetChoice.apply(construct, file, file.presets[index])
        expect(open()).toBe(strings)
        choose(0)
        expect(open()).toBe(strings)
        choose(1)
        expect(open()).toBe(strings)
        choose(2)
        expect(open()).toBe(volume)
        editing.modify(() => modules.TutorialChecks.parameterOf(project, box, parameter).setValue(0.3))
        expect(open()).toBe(volume)
        perform(volume)
        expect(open()).toBeUndefined()
        choose(0)
        expect(open()).toBe(strings)
        presetFile.mockRestore()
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
