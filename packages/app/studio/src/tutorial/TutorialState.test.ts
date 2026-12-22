import {beforeAll, beforeEach, describe, expect, it, vi} from "vitest"
import {isDefined, isInstanceOf, Option, Terminable, UUID} from "@opendaw/lib-std"
import {EffectDeviceSchemaBox} from "@opendaw/lib-box"
import {PPQN} from "@opendaw/lib-dsp"
import {NoteEventBox, NoteEventCollectionBox} from "@opendaw/studio-boxes"
import {AudioUnitBoxAdapter, InstrumentFactories, ProjectSkeleton} from "@opendaw/studio-adapters"
import type {ProjectEnv} from "@opendaw/studio-core"
import {TutorialAction} from "./Tutorial"
import dubTechno from "./fixtures/dub-techno.json"

// studio-core extends browser classes when it loads
const load = async () => {
    vi.stubGlobal("AudioWorkletNode", class {})
    const [{Project, EffectFactories}, {TutorialChecks}, {TutorialState}, {TutorialFile}] = await Promise.all([
        import("@opendaw/studio-core"), import("./TutorialChecks"), import("./TutorialState"), import("./TutorialFile")])
    return {Project, EffectFactories, TutorialChecks, TutorialState, tutorial: TutorialFile.parse(dubTechno)}
}

const createEnv = (): ProjectEnv => ({
    audioContext: undefined, audioWorklets: undefined,
    sampleManager: {
        getOrCreate: (uuid: UUID.Bytes) => ({
            get data() {return Option.None}, get peaks() {return Option.None}, get uuid() {return uuid},
            get state() {return {type: "idle"} as const}, invalidate() {}, subscribe: () => Terminable.Empty
        }),
        record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
    },
    soundfontManager: undefined, sampleService: undefined, soundfontService: undefined
}) as unknown as ProjectEnv

const setup = ({Project, EffectFactories, TutorialChecks, TutorialState, tutorial}: Awaited<ReturnType<typeof load>>) => {
    const project = Project.fromSkeleton(createEnv(), ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: true}))
    const {editing, api, boxGraph, timelineBox: {loopArea}} = project
    const state = new TutorialState(project, tutorial)
    const open = () => state.find(false).unwrapOrUndefined()
    // what the user does for a step
    const perform = (action: TutorialAction): void => {
        switch (action.type) {
            case "add-instrument":
                editing.modify(() => {
                    const {instrumentBox} = api.createInstrument(InstrumentFactories[action.instrument])
                    if (isDefined(action.preset)) {instrumentBox.label.setValue(action.preset)}
                })
                break
            case "add-effect": {
                const {audioEffects} = state.instrument(action.instrument)
                editing.modify(() => api.insertEffect(audioEffects, EffectFactories.AudioNamed[action.effect],
                    audioEffects.pointerHub.incoming().length))
                break
            }
            case "create-region": {
                const trackBox = project.boxAdapters.adapterFor(state.instrument(action.instrument), AudioUnitBoxAdapter)
                    .tracks.values()[0].box
                editing.modify(() => api.createNoteRegion({trackBox, position: (action.bar - 1) * PPQN.Bar, duration: PPQN.Bar}))
                break
            }
            case "draw-notes": {
                const {events} = state.region(action.region).events.targetVertex.unwrap("targetVertex").box.asBox(NoteEventCollectionBox)
                action.notes.forEach(({pitch, position, duration}) => editing.modify(() =>
                    NoteEventBox.create(boxGraph, UUID.generate(), box => {
                        box.events.refer(events)
                        box.pitch.setValue(pitch)
                        box.position.setValue(position)
                        box.duration.setValue(duration)
                    })))
                break
            }
            case "loop-region":
                editing.modify(() => state.region(action.region).loopDuration.setValue(action.duration))
                break
            case "loop-bars":
                editing.modify(() => loopArea.to.setValue(action.bars * PPQN.Bar))
                break
            case "loop-on":
                editing.modify(() => loopArea.enabled.setValue(true))
                break
            case "set-value":
            case "choose-value": {
                const parameter = TutorialChecks.parameterOf(project, state.device(action.device), action.parameter)
                editing.modify(() => parameter.setValue(action.value))
                break
            }
            case "rename":
                editing.modify(() => state.device(action.instrument).label.setValue(action.name))
                break
            case "listen":
                state.find(false).ifSome(position => state.markConfirmed(position))
                break
        }
    }
    const performUntil = (isEnd: (action: TutorialAction) => boolean): void => {
        for (const action of tutorial.chapters.flatMap(({steps}) => steps.map(({action}) => action))) {
            expect(open()?.action).toBe(action)
            if (isEnd(action)) {return}
            perform(action)
        }
    }
    return {project, tutorial, state, open, perform, performUntil}
}

describe("TutorialState", () => {
    let modules: Awaited<ReturnType<typeof load>>
    let context: { current: ReturnType<typeof setup> }
    beforeAll(async () => {modules = await load()})
    beforeEach(() => {context = {current: setup(modules)}})

    it("moves on by one step for each thing done, up to the project the tutorial promises", () => {
        const {project, tutorial, state, open, perform} = context.current
        const steps = tutorial.chapters.flatMap(({steps}) => steps.map(({action}) => action))
        steps.forEach(action => {
            expect(open()?.action).toBe(action)
            perform(action)
        })
        expect(open()).toBeUndefined()
        const {TutorialChecks} = modules
        const {timelineBox: {bpm, loopArea}} = project
        expect([bpm.getValue(), loopArea.enabled.getValue(), loopArea.from.getValue(), loopArea.to.getValue()]).toEqual([120, true, 0, 3840])
        const notesOf = (region: string) => TutorialChecks.eventsOf(state.region(region)).map(TutorialChecks.noteOf)
            .map(({pitch, position, duration}) => [pitch, position, duration])
            .toSorted((left, right) => left[0] - right[0] || left[1] - right[1])
        expect(notesOf("beat")).toEqual([
            [60, 0, 240], [60, 960, 240], [60, 1920, 240], [60, 2880, 240], [65, 480, 240], [65, 3600, 240], [66, 1680, 240],
            [75, 480, 240], [75, 1440, 240], [75, 2400, 240], [75, 3360, 240]
        ])
        expect(notesOf("chord")).toEqual([[60, 480, 240], [63, 480, 240], [67, 480, 240]])
        expect(notesOf("line")).toEqual([[60, 0, 480], [60, 960, 480], [63, 1440, 480]])
        expect([state.region("line").duration.getValue(), state.region("line").loopDuration.getValue()]).toEqual([3840, 1920])
        const valueOf = (device: string, path: string) => TutorialChecks.parameterOf(project, state.device(device), path).getValue()
        expect(["cutoff", "filterEnvelope", "sustain", "oscillators.0.octave", "oscillators.0.waveform"].map(path => valueOf("chords", path)))
            .toEqual([20, 1, 0, -2, 2])
        expect(valueOf("chords", "decay")).toBeCloseTo(0.2)
        expect(["voicingMode", "oscillators.0.octave", "oscillators.0.waveform", "cutoff"].map(path => valueOf("bass", path)))
            .toEqual([0, -2, 0, 8000])
        expect([valueOf("reverb", "wet"), valueOf("reverb", "preDelay")]).toEqual([-9, 33])
        expect(valueOf("reverb", "decay")).toBeCloseTo(0.85)
        expect(["drums", "chords", "bass"].map(name => state.device(name).label.getValue())).toEqual(["openDrum 808", "Chords", "Bass"])
        expect(TutorialChecks.effectsOf(state.instrument("chords")).toSorted((left, right) => left.index.getValue() - right.index.getValue()))
            .toEqual([state.device("reverb"), state.device("delay")])
    })

    it("recognizes the finished project, and names the first step that is missing in it", () => {
        const {project, tutorial, state, perform} = context.current
        const {TutorialState} = modules
        expect(TutorialState.missingIn(project, tutorial).unwrap().action).toMatchObject({type: "add-instrument", as: "drums"})
        tutorial.chapters.flatMap(({steps}) => steps.map(({action}) => action)).forEach(action => {
            state.find(false)
            perform(action)
        })
        expect(TutorialState.missingIn(project, tutorial).isEmpty()).toBe(true)
        project.editing.modify(() => state.device("bass").label.setValue("Sub"))
        expect(TutorialState.missingIn(project, tutorial).unwrap().action).toMatchObject({type: "add-instrument", as: "bass"})
    })

    it("goes back to the step whose result was undone, all the way to the start and forth again", () => {
        const {project, open, performUntil} = context.current
        performUntil(action => action.type === "loop-region")
        // more than there are history steps
        for (let count = 0; count < 100; count++) {
            project.editing.undo()
            open()
        }
        expect(open()?.action.type).toBe("add-instrument")
        for (let count = 0; count < 100; count++) {project.editing.redo()}
        expect(open()?.action).toMatchObject({type: "loop-region"})
    })

    it("does not take the first synthesizer for the second one", () => {
        const {state, open, perform, performUntil} = context.current
        performUntil(action => action.type === "add-instrument" && action.as === "bass")
        expect(open()?.action).toMatchObject({as: "bass"})
        perform({type: "add-instrument", instrument: "Vaporisateur", as: "bass"})
        expect(open()?.action).toMatchObject({type: "rename", instrument: "bass"})
        expect(state.instrument("bass")).not.toBe(state.instrument("chords"))
    })

    it("does not take another drum machine and names the one that is not needed", () => {
        const {state, open, perform} = context.current
        perform({type: "add-instrument", instrument: "Playfield", preset: "another kit", as: "drums"})
        expect(open()?.action.type).toBe("add-instrument")
        expect(state.strayInstrument().flatMap(modules.TutorialChecks.instrumentOf).unwrap().label.getValue()).toBe("another kit")
    })

    it("waits for Ok in the Device Browser", () => {
        const {state, perform} = context.current
        perform({type: "add-instrument", instrument: "Playfield", preset: "openDrum 808", as: "drums"})
        expect(state.find(true).unwrap().action.type).toBe("add-instrument")
        expect(state.find(false).unwrap().action.type).toBe("create-region")
    })

    it("knows a renamed instrument again after deleting it and undo", () => {
        const {project, state, open, performUntil} = context.current
        performUntil(action => action.type === "add-effect" && action.as === "reverb")
        project.editing.modify(() => state.device("drums").label.setValue("My drums"))
        const {input} = state.instrument("drums")
        project.editing.modify(() => project.api.deleteAudioUnit(state.instrument("drums")))
        expect(open()?.action).toMatchObject({type: "add-instrument", as: "drums"})
        expect(input.isAttached()).toBe(false)
        project.editing.undo()
        expect(open()?.action).toMatchObject({type: "add-effect", as: "reverb"})
        expect(state.device("drums").label.getValue()).toBe("My drums")
    })

    it("does not count an effect that sits on another track", () => {
        const {project, state, open, performUntil} = context.current
        performUntil(action => action.type === "set-value" && action.device === "reverb")
        const reverb = state.device("reverb")
        if (!isInstanceOf(reverb, EffectDeviceSchemaBox)) {throw new Error("no effect")}
        project.editing.modify(() => reverb.host.refer(state.instrument("drums").audioEffects))
        expect(open()?.action).toMatchObject({type: "add-effect", as: "reverb"})
    })

    it("does not take a preset of the synthesizer for the synthesizer", () => {
        const {project, state, open, performUntil} = context.current
        performUntil(action => action.type === "add-instrument" && action.as === "chords")
        project.editing.modify(() =>
            project.api.createInstrument(InstrumentFactories.Vaporisateur).instrumentBox.label.setValue("Bounce Blobs"))
        expect(open()?.action).toMatchObject({type: "add-instrument", as: "chords"})
        expect(state.strayInstrument().flatMap(modules.TutorialChecks.instrumentOf).unwrap().label.getValue()).toBe("Bounce Blobs")
    })

    it("reports a wrong note in the step the user draws in, and only there", () => {
        const {open, state, perform, performUntil} = context.current
        const isClap = (action: TutorialAction) => action.type === "draw-notes" && action.sound === "hand clap"
        performUntil(isClap)
        const wrong = {pitch: 66, position: 1920, duration: 240}
        perform({type: "draw-notes", region: "beat", notes: [wrong]})
        const action = open()?.action
        expect(action).toMatchObject({sound: "hand clap"})
        if (action?.type !== "draw-notes") {return}
        expect(state.issueOf(action).unwrap()).toEqual({type: "extra", note: wrong})
        perform(action)
        expect(open()?.action).toMatchObject({sound: "rim shot"})
    })

    it("reports a wrong note after the last drawing until it is gone", () => {
        const {open, perform, performUntil, state, project} = context.current
        performUntil(action => action.type === "add-instrument" && action.as === "chords")
        perform({type: "draw-notes", region: "beat", notes: [{pitch: 40, position: 0, duration: 240}]})
        expect(open()?.action).toMatchObject({sound: "rim shot"})
        const wrong = modules.TutorialChecks.eventsOf(state.region("beat")).find(({pitch}) => pitch.getValue() === 40)
        project.editing.modify(() => wrong?.delete())
        expect(open()?.action).toMatchObject({type: "add-instrument", as: "chords"})
    })

    it("asks to repair the loop of a region that has to play in full", () => {
        const {open, state, performUntil, project} = context.current
        performUntil(action => action.type === "add-instrument" && action.as === "chords")
        project.editing.modify(() => state.region("beat").loopDuration.setValue(1920))
        expect(open()?.action).toMatchObject({type: "create-region", as: "beat"})
        project.editing.undo()
        expect(open()?.action).toMatchObject({type: "add-instrument", as: "chords"})
    })

    it("goes back to the region when its track was deleted", () => {
        const {open, state, performUntil, project} = context.current
        performUntil(action => action.type === "draw-notes" && action.region === "chord")
        const unit = state.instrument("chords")
        const adapter = project.boxAdapters.adapterFor(unit, AudioUnitBoxAdapter)
        project.editing.modify(() => adapter.deleteTrack(adapter.tracks.values()[0]))
        expect(open()?.action).toMatchObject({type: "create-region", as: "chord"})
        expect(modules.TutorialChecks.hasRegionTrack(unit)).toBe(false)
        project.editing.undo()
        expect(open()?.action).toMatchObject({type: "draw-notes", region: "chord"})
    })

    it("asks for the right order of the effects", () => {
        const {project, state, open, performUntil} = context.current
        performUntil(action => action.type === "add-effect" && action.as === "delay")
        const {audioEffects} = state.instrument("chords")
        project.editing.modify(() => project.api.insertEffect(audioEffects, modules.EffectFactories.AudioNamed.Delay, 0))
        const action = open()?.action
        expect(action).toMatchObject({type: "add-effect", as: "delay"})
        if (action?.type !== "add-effect") {return}
        expect(state.misorderedBefore(action).unwrap()).toBe(state.device("reverb"))
    })
})
