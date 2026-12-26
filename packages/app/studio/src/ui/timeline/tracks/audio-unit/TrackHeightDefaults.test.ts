import {afterEach, describe, expect, it} from "vitest"
import {asInstanceOf, isDefined, isInstanceOf, Option, Terminable, UUID} from "@opendaw/lib-std"
import {BoxGraph} from "@opendaw/lib-box"
import {InstrumentFactories, PresetEncoder, ProjectSkeleton} from "@opendaw/studio-adapters"
import {TrackBox, ViewStateBox} from "@opendaw/studio-boxes"
import type {ProjectEnv} from "@opendaw/studio-core"

if (!isDefined(Reflect.get(globalThis, "AudioWorkletNode"))) {
    Reflect.set(globalThis, "AudioWorkletNode", class {})
}

const createSampleManager = () => ({
    getOrCreate: (uuid: UUID.Bytes) => ({
        get data() {return Option.None},
        get peaks() {return Option.None},
        get uuid() {return uuid},
        get state() {return {type: "idle"} as const},
        invalidate() {},
        subscribe: () => Terminable.Empty
    }),
    record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
})

const createEnv = (): ProjectEnv => ({
    audioContext: undefined, audioWorklets: undefined, sampleManager: createSampleManager(),
    soundfontManager: undefined, sampleService: undefined, soundfontService: undefined
}) as unknown as ProjectEnv

afterEach(async () => {
    const {TrackHeightDefaults} = await import("@opendaw/studio-core")
    TrackHeightDefaults.remember(0)
})

const createProject = async () => {
    const {Project} = await import("@opendaw/studio-core")
    return Project.fromSkeleton(createEnv(), ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false}))
}

const viewStateCount = (boxGraph: BoxGraph): number => boxGraph.boxes().filter(box => isInstanceOf(box, ViewStateBox)).length

describe("new track height defaults", () => {
    it("defaults older preferences to no remembered height", async () => {
        const {StudioSettingsSchema} = await import("@opendaw/studio-core")
        const settings = StudioSettingsSchema.parse({timeline: {
            markers: false, tempo: true, signature: false, clips: true, "follow-cursor": false
        }})
        expect(settings.timeline["default-track-height"]).toBe(0)
        expect(settings.timeline.markers).toBe(false)
        expect(settings.timeline.tempo).toBe(true)
    })
    it("uses the latest remembered height for new instruments and lanes without changing existing tracks", async () => {
        const {TrackHeightDefaults} = await import("@opendaw/studio-core")
        const project = await createProject()
        const {viewStates} = project.userEditingManager
        const first = project.editing.modify(() => project.api.createInstrument(InstrumentFactories.Nano)).unwrap()
        expect(viewStates.height(first.trackBox).getValue()).toBe(0)
        expect(viewStateCount(project.boxGraph)).toBe(0)
        TrackHeightDefaults.remember(93)
        const second = project.editing.modify(() => project.api.createInstrument(InstrumentFactories.Nano)).unwrap()
        expect(viewStates.height(second.trackBox).getValue()).toBe(93)
        const lane = project.editing.modify(() => project.api.createAudioTrack(second.audioUnitBox, 1)).unwrap()
        expect(viewStates.height(lane).getValue()).toBe(93)
        expect(viewStates.height(first.trackBox).getValue()).toBe(0)
        project.terminate()
    })
    it("does not overwrite saved heights when the default changes", async () => {
        const {TrackHeightDefaults} = await import("@opendaw/studio-core")
        const project = await createProject()
        const {viewStates} = project.userEditingManager
        const {trackBox} = project.editing.modify(() => project.api.createInstrument(InstrumentFactories.Nano)).unwrap()
        project.editing.modify(() => viewStates.height(trackBox).setValue(120))
        TrackHeightDefaults.remember(80)
        expect(viewStates.height(trackBox).getValue()).toBe(120)
        project.terminate()
    })
    it("gives duplicated instruments the remembered height", async () => {
        const {TrackHeightDefaults} = await import("@opendaw/studio-core")
        const project = await createProject()
        const {viewStates} = project.userEditingManager
        const {audioUnitBox} = project.editing.modify(() => project.api.createInstrument(InstrumentFactories.Nano)).unwrap()
        TrackHeightDefaults.remember(77)
        const [copy] = project.editing.modify(() => project.grouping.duplicate([audioUnitBox])).unwrap()
        const tracks = copy.tracks.pointerHub.incoming()
        expect(tracks.length).toBe(1)
        tracks.forEach(({box}) => expect(viewStates.height(asInstanceOf(box, TrackBox)).getValue()).toBe(77))
        project.terminate()
    })
    it("gives an instrument added from a preset the remembered height", async () => {
        const {TrackHeightDefaults} = await import("@opendaw/studio-core")
        const {DeviceSlot} = await import("@/ui/browse/DeviceSlot")
        const project = await createProject()
        const {viewStates} = project.userEditingManager
        const {audioUnitBox} = project.editing.modify(() => project.api.createInstrument(InstrumentFactories.Nano)).unwrap()
        const bytes = PresetEncoder.encode(audioUnitBox)
        TrackHeightDefaults.remember(77)
        const placed = project.editing.modify(() => DeviceSlot.placePreset(project,
            {type: "new-instrument", insertion: project.api.insertionAfterEditing()}, bytes, "Nano", false)).unwrap()
        expect(placed).toBe(true)
        const added = project.rootBoxAdapter.audioUnits.adapters()
            .filter(unit => unit.isInstrument && unit.box !== audioUnitBox)
        expect(added.length).toBe(1)
        const tracks = added[0].box.tracks.pointerHub.incoming()
        expect(tracks.length).toBe(1)
        tracks.forEach(({box}) => expect(viewStates.height(asInstanceOf(box, TrackBox)).getValue()).toBe(77))
        project.terminate()
    })
    it("remembers whole pixels", async () => {
        const {TrackHeightDefaults} = await import("@opendaw/studio-core")
        TrackHeightDefaults.remember(97.6)
        expect(TrackHeightDefaults.get()).toBe(98)
    })
})
