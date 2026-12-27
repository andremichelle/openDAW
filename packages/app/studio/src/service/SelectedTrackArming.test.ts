import {afterEach, describe, expect, it, vi} from "vitest"
import {DefaultObservableValue, Option, Terminable, UUID} from "@opendaw/lib-std"
import {InstrumentFactories, ProjectSkeleton} from "@opendaw/studio-adapters"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {SelectedTrackArming} from "./SelectedTrackArming"

vi.hoisted(() => {
    if (Reflect.get(globalThis, "AudioWorkletNode") === undefined) {Reflect.set(globalThis, "AudioWorkletNode", class {})}
})
const sampleManager = () => ({
    getOrCreate: (uuid: UUID.Bytes) => ({
        get data() {return Option.None}, get peaks() {return Option.None}, get uuid() {return uuid},
        get state() {return {type: "idle"} as const}, invalidate() {}, subscribe: () => Terminable.Empty
    }), record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
})
const createNode = () => ({gain: {value: 1.0}, pan: {value: 0.0}, channelCount: 2, connect: () => {}, disconnect: () => {}})
const settle = () => new Promise(resolve => setTimeout(resolve, 0))
const setup = async (enabled: boolean, armedOnLoad: boolean = false) => {
    const {Project, StudioPreferences} = await import("@opendaw/studio-core")
    StudioPreferences.settings.editing["arm-selected-track"] = enabled
    await settle()
    const project = Project.fromSkeleton({
        audioContext: {createGain: createNode, createChannelMerger: createNode, createChannelSplitter: createNode, createStereoPanner: createNode}, audioWorklets: undefined, sampleManager: sampleManager(),
        soundfontManager: undefined, sampleService: undefined, soundfontService: undefined
    } as unknown as Parameters<typeof Project.fromSkeleton>[0],
    ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false}))
    const [first, second, audio] = project.editing.modify(() => [
        project.api.createAnyInstrument(InstrumentFactories.Neon).audioUnitBox,
        project.api.createAnyInstrument(InstrumentFactories.Neon).audioUnitBox,
        project.api.createAnyInstrument(InstrumentFactories.Tape).audioUnitBox
    ]).unwrap("units")
    const armed = (unit: AudioUnitBox) => project.captureDevices.get(unit.address.uuid).unwrap("capture").armed
    const select = async (unit: AudioUnitBox) => {
        project.userEditingManager.audioUnit.edit(unit.editing)
        await settle()
    }
    const recording = new DefaultObservableValue(false)
    vi.spyOn(project.engine, "isRecording", "get").mockReturnValue(recording)
    await select(first)
    if (armedOnLoad) {[first, second].forEach(unit => armed(unit).setValue(true))}
    const installed = SelectedTrackArming.install(project)
    await settle()
    return {project, preferences: StudioPreferences, installed, recording, first, second, audio, armed, select}
}

describe("SelectedTrackArming", () => {
    afterEach(async () => {
        const {StudioPreferences} = await import("@opendaw/studio-core")
        StudioPreferences.settings.editing["arm-selected-track"] = false
        await settle()
    })
    it("is off by default and then arms nothing", async () => {
        const {StudioSettingsSchema} = await import("@opendaw/studio-core")
        expect(StudioSettingsSchema.parse({}).editing["arm-selected-track"]).toBe(false)
        // stored settings from before the preference keep their other values
        expect(StudioSettingsSchema.parse({editing: {"overlapping-regions-behaviour": "push-existing", "show-clipboard-menu": true}}).editing)
            .toEqual({"overlapping-regions-behaviour": "push-existing", "show-clipboard-menu": true, "arm-selected-track": false})
        const {first, second, armed, select} = await setup(false)
        await select(second)
        expect([armed(first).getValue(), armed(second).getValue()]).toEqual([false, false])
    })
    it("arms the selected note track and disarms the one before", async () => {
        const {first, second, armed, select} = await setup(true)
        expect([armed(first).getValue(), armed(second).getValue()]).toEqual([true, false])
        await select(second)
        expect([armed(first).getValue(), armed(second).getValue()]).toEqual([false, true])
    })
    it("never arms an audio track and never disarms one", async () => {
        const {first, second, audio, armed, select} = await setup(true)
        await select(audio)
        expect([armed(first).getValue(), armed(audio).getValue()]).toEqual([true, false])
        const setValue = vi.spyOn(armed(audio), "setValue")
        await select(second)
        expect(setValue).not.toHaveBeenCalled()
        expect([armed(first).getValue(), armed(second).getValue()]).toEqual([false, true])
    })
    it("leaves a track disarmed by hand alone until another one was selected", async () => {
        const {first, second, armed, select} = await setup(true)
        armed(first).setValue(false)
        await select(first)
        expect(armed(first).getValue()).toBe(false)
        await select(second)
        await select(first)
        expect(armed(first).getValue()).toBe(true)
    })
    it("leaves the arming alone while recording and for a frozen track", async () => {
        const {project, recording, first, second, armed, select} = await setup(true)
        const isRecording = vi.spyOn(project, "isRecording").mockReturnValue(true)
        recording.setValue(true)
        await select(second)
        expect([armed(first).getValue(), armed(second).getValue()]).toEqual([true, false])
        isRecording.mockReturnValue(false)
        recording.setValue(false)
        await settle()
        // the track selected during the take follows once it ended
        expect([armed(first).getValue(), armed(second).getValue()]).toEqual([false, true])
        await select(first)
        vi.spyOn(project.audioUnitFreeze, "isFrozenUuid").mockReturnValue(true)
        await select(second)
        expect([armed(first).getValue(), armed(second).getValue()]).toEqual([true, false])
    })
    it("keeps the arming a project was saved with until another track is selected", async () => {
        const {first, second, armed, select} = await setup(true, true)
        expect([armed(first).getValue(), armed(second).getValue()]).toEqual([true, true])
        await select(second)
        expect([armed(first).getValue(), armed(second).getValue()]).toEqual([false, true])
    })
    it("arms the selected track of an opened project at once, before the MIDI access check counts", async () => {
        const {project, installed, first, armed} = await setup(true)
        installed.terminate()
        armed(first).setValue(false)
        const next = SelectedTrackArming.install(project)
        expect(armed(first).getValue()).toBe(true)
        next.terminate()
    })
    it("arms at once when switched on and stops when the project closes", async () => {
        const {preferences, installed, first, second, armed, select} = await setup(false)
        preferences.settings.editing["arm-selected-track"] = true
        await settle()
        expect(armed(first).getValue()).toBe(true)
        installed.terminate()
        await select(second)
        expect([armed(first).getValue(), armed(second).getValue()]).toEqual([true, false])
    })
})
