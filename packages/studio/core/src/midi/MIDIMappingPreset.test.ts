import {afterEach, describe, expect, it} from "vitest"
import {isDefined, Option, Terminable, Terminator, UUID} from "@opendaw/lib-std"
import {MidiData} from "@opendaw/lib-midi"
import {InstrumentFactories, ProjectSkeleton} from "@opendaw/studio-adapters"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import type {ProjectEnv} from "../project/ProjectEnv"
import type {Project} from "../project/Project"
import {MIDIMappingPreset} from "./MIDIMappingPreset"
import {MIDIEncoding} from "./MIDIEncoding"
import {MIDITakeover} from "./MIDITakeover"
import {MIDIKeyMode} from "./MIDIKeyMode"

// jsdom lacks AudioWorkletNode, which EngineWorklet extends at module-eval time.
if (!isDefined(Reflect.get(globalThis, "AudioWorkletNode"))) {
    Reflect.set(globalThis, "AudioWorkletNode", class {})
}

// Tape instruments build a gain stage, so the context needs the two node factories the instrument uses.
const createEnv = (): ProjectEnv => ({
    audioContext: {
        currentTime: 0, sampleRate: 48000,
        createGain: () => ({connect: () => {}, disconnect: () => {}, gain: {value: 1}}),
        createStereoPanner: () => ({connect: () => {}, disconnect: () => {}, pan: {value: 0}}),
        createChannelSplitter: () => ({connect: () => {}, disconnect: () => {}}),
        createChannelMerger: () => ({connect: () => {}, disconnect: () => {}})
    },
    audioWorklets: undefined,
    sampleManager: {
        getOrCreate: (uuid: UUID.Bytes) => ({
            get data() {return Option.None},
            get peaks() {return Option.None},
            get uuid() {return uuid},
            get state() {return {type: "idle"} as const},
            invalidate() {},
            subscribe: () => Terminable.Empty
        }),
        record: () => {},
        invalidate: () => {},
        remove: () => {},
        register: () => Terminable.Empty
    },
    soundfontManager: undefined,
    sampleService: undefined,
    soundfontService: undefined
}) as unknown as ProjectEnv

const lifecycle = new Terminator()

const createProject = async (): Promise<Project> => {
    const {Project} = await import("../project/Project")
    return lifecycle.own(Project.fromSkeleton(createEnv(), ProjectSkeleton.empty({
        createDefaultUser: true, createOutputMaximizer: false
    })))
}

// Creates a Tape instrument and returns its audio unit; label overrides the unique name the API picks.
const addTape = (project: Project, label?: string): AudioUnitBox => project.editing.modify(() => {
    const {audioUnitBox, instrumentBox} = project.api.createInstrument(InstrumentFactories.Tape)
    if (isDefined(label)) {instrumentBox.label.setValue(label)}
    return audioUnitBox
}).unwrap("no tape")

// Maps the tape volume to CC 7 on channel 2 with non-default settings through map mode.
const createMappedProject = async (): Promise<{project: Project, unit: AudioUnitBox}> => {
    const project = await createProject()
    const unit = addTape(project)
    const {midiLearning} = project
    midiLearning.mapMode.setValue(true)
    midiLearning.mapTarget.wrap(unit.volume as unknown as Parameters<typeof midiLearning.mapTarget.wrap>[0])
    midiLearning.receive(MidiData.control(2, 7, 0), "")
    midiLearning.mapMode.setValue(false)
    project.editing.modify(() => {
        const box = midiLearning.controllerBoxes()[0]
        box.min.setValue(0.25)
        box.max.setValue(0.75)
        box.takeover.setValue(MIDITakeover.Scaling)
        box.encoding.setValue(MIDIEncoding.Absolute)
    })
    return {project, unit}
}

// Adds a momentary key mapping on the tape panning next to the MIDI mapping on its volume.
const createKeyMappedProject = async (): Promise<{project: Project, unit: AudioUnitBox}> => {
    const {project, unit} = await createMappedProject()
    const {midiLearning} = project
    midiLearning.bindKey(unit.panning as unknown as Parameters<typeof midiLearning.bindKey>[0], "KeyQ")
    midiLearning.setKeyMode(unit.panning.address, MIDIKeyMode.Momentary)
    return {project, unit}
}

describe("MIDIMappingPreset", () => {
    afterEach(() => lifecycle.terminate())

    it("exports a mapping with address and names", async () => {
        const {project, unit} = await createMappedProject()
        const preset = MIDIMappingPreset.create(project)
        expect(preset.version).toBe(2)
        expect(preset.mappings.length).toBe(1)
        const [entry] = preset.mappings
        expect(entry.address).toBe(unit.volume.address.toString())
        expect(entry.unit).toBe("Audio Track")
        expect(entry.parameter).toBe("Volume")
        expect(entry.channel).toBe(2)
        expect(entry.controlId).toBe(7)
        expect(entry.min).toBeCloseTo(0.25, 6)
        expect(entry.max).toBeCloseTo(0.75, 6)
        expect(entry.takeover).toBe(MIDITakeover.Scaling)
        expect(entry.keyCode).toBe("")
        expect(entry.keyMode).toBe(MIDIKeyMode.Toggle)
    })

    it("exports a key mapping with its key and mode", async () => {
        const {project, unit} = await createKeyMappedProject()
        const preset = MIDIMappingPreset.create(project)
        expect(preset.mappings.length).toBe(2)
        const entry = preset.mappings.find(({keyCode}) => keyCode !== "")
        expect(entry?.address).toBe(unit.panning.address.toString())
        expect(entry?.keyCode).toBe("KeyQ")
        expect(entry?.keyMode).toBe(MIDIKeyMode.Momentary)
    })

    it("imports a key mapping into another project", async () => {
        const {project} = await createKeyMappedProject()
        const preset = MIDIMappingPreset.parse(JSON.stringify(MIDIMappingPreset.create(project))).unwrap("parse")
        const other = await createProject()
        const otherUnit = addTape(other)
        expect(MIDIMappingPreset.apply(other, preset)).toEqual({imported: 2, replaced: 0, skipped: 0})
        expect(other.midiLearning.hasKeyConnection(otherUnit.panning.address)).toBe(true)
        expect(other.midiLearning.keyMode(otherUnit.panning.address).unwrap("keyMode")).toBe(MIDIKeyMode.Momentary)
        expect(other.midiLearning.hasMidiConnection(otherUnit.volume.address)).toBe(true)
    })

    it("imports a version 1 file as MIDI mappings", async () => {
        const {project} = await createMappedProject()
        const mappings = MIDIMappingPreset.create(project).mappings.map(({keyCode: _, keyMode: __, ...entry}) => entry)
        const preset = MIDIMappingPreset.parse(JSON.stringify({version: 1, mappings})).unwrap("parse")
        expect(preset.mappings[0].keyCode).toBe("")
        expect(preset.mappings[0].keyMode).toBe(MIDIKeyMode.Toggle)
        const other = await createProject()
        const otherUnit = addTape(other)
        expect(MIDIMappingPreset.apply(other, preset)).toEqual({imported: 1, replaced: 0, skipped: 0})
        expect(other.midiLearning.hasMidiConnection(otherUnit.volume.address)).toBe(true)
    })

    it("imports a key mapping with jump takeover and absolute encoding", async () => {
        const {project, unit} = await createKeyMappedProject()
        const mappings = MIDIMappingPreset.create(project).mappings.map(entry => entry.keyCode === ""
            ? entry : {...entry, takeover: MIDITakeover.Pickup, encoding: MIDIEncoding.TwosComplement})
        MIDIMappingPreset.apply(project, {version: 2, mappings})
        const box = project.midiLearning.mappingBoxes().find(({keyCode}) => keyCode.getValue() === "KeyQ")
        expect(box?.parameter.targetAddress.unwrap("target").equals(unit.panning.address)).toBe(true)
        expect(box?.takeover.getValue()).toBe(MIDITakeover.Jump)
        expect(box?.encoding.getValue()).toBe(MIDIEncoding.Absolute)
    })

    it("turns a key mapping into the imported MIDI mapping and the other way round", async () => {
        const {project, unit} = await createKeyMappedProject()
        const swapped = MIDIMappingPreset.create(project).mappings.map(entry => ({
            ...entry,
            address: entry.keyCode === "" ? unit.panning.address.toString() : unit.volume.address.toString()
        }))
        expect(MIDIMappingPreset.apply(project, {version: 2, mappings: swapped}))
            .toEqual({imported: 2, replaced: 2, skipped: 0})
        expect(project.midiLearning.hasMidiConnection(unit.panning.address)).toBe(true)
        expect(project.midiLearning.hasKeyConnection(unit.volume.address)).toBe(true)
        expect(project.midiLearning.keyMode(unit.volume.address).unwrap("keyMode")).toBe(MIDIKeyMode.Momentary)
        expect(project.midiLearning.mappingBoxes().length).toBe(2)
    })

    it("round-trips both kinds through JSON text", async () => {
        const {project} = await createKeyMappedProject()
        const preset = MIDIMappingPreset.create(project)
        expect(MIDIMappingPreset.parse(JSON.stringify(preset)).unwrap("parse failed")).toEqual(preset)
    })

    it("round-trips through JSON text", async () => {
        const {project} = await createMappedProject()
        const preset = MIDIMappingPreset.create(project)
        const parsed = MIDIMappingPreset.parse(JSON.stringify(preset)).unwrap("parse failed")
        expect(parsed).toEqual(preset)
    })

    it("imports into the same project by address", async () => {
        const {project, unit} = await createMappedProject()
        const preset = MIDIMappingPreset.create(project)
        project.midiLearning.forgetMidiConnection(unit.volume.address)
        const result = MIDIMappingPreset.apply(project, preset)
        expect(result).toEqual({imported: 1, replaced: 0, skipped: 0})
        const box = project.midiLearning.controllerBoxes()[0]
        expect(box.parameter.targetAddress.unwrap("target").equals(unit.volume.address)).toBe(true)
        expect(box.controlId.getValue()).toBe(7)
        expect(box.deviceChannel.getValue()).toBe(2)
        expect(box.max.getValue()).toBeCloseTo(0.75, 6)
        expect(box.takeover.getValue()).toBe(MIDITakeover.Scaling)
    })

    it("imports into another project by names", async () => {
        const {project} = await createMappedProject()
        const preset = MIDIMappingPreset.create(project)
        const other = await createProject()
        const otherUnit = addTape(other)
        const result = MIDIMappingPreset.apply(other, preset)
        expect(result).toEqual({imported: 1, replaced: 0, skipped: 0})
        expect(other.midiLearning.hasMidiConnection(otherUnit.volume.address)).toBe(true)
    })

    it("skips an ambiguous name match", async () => {
        const {project} = await createMappedProject()
        const preset = MIDIMappingPreset.create(project)
        const other = await createProject()
        addTape(other)
        addTape(other, "Audio Track")
        const result = MIDIMappingPreset.apply(other, preset)
        expect(result).toEqual({imported: 0, replaced: 0, skipped: 1})
        expect(other.midiLearning.numberOfConnections).toBe(0)
    })

    it("skips a mapping without any match", async () => {
        const {project} = await createMappedProject()
        const preset = MIDIMappingPreset.create(project)
        const other = await createProject()
        const result = MIDIMappingPreset.apply(other, preset)
        expect(result).toEqual({imported: 0, replaced: 0, skipped: 1})
    })

    it("replaces an existing binding on the same parameter", async () => {
        const {project} = await createMappedProject()
        const preset = MIDIMappingPreset.create(project)
        const result = MIDIMappingPreset.apply(project, preset)
        expect(result).toEqual({imported: 1, replaced: 1, skipped: 0})
        expect(project.midiLearning.numberOfConnections).toBe(1)
    })

    it("rejects malformed input", () => {
        expect(MIDIMappingPreset.parse("{").isEmpty()).toBe(true)
        expect(MIDIMappingPreset.parse("null").isEmpty()).toBe(true)
        expect(MIDIMappingPreset.parse('{"version":3,"mappings":[]}').isEmpty()).toBe(true)
        expect(MIDIMappingPreset.parse('{"version":2,"mappings":[]}').nonEmpty()).toBe(true)
        expect(MIDIMappingPreset.parse('{"version":1}').isEmpty()).toBe(true)
        const entry = {address: "a", unit: "u", owner: "o", parameter: "p", deviceId: "", filterDeviceId: "", channel: 0,
            min: 0, max: 1, takeover: 0, encoding: 0}
        expect(MIDIMappingPreset.parse(JSON.stringify({version: 1, mappings: [entry]})).isEmpty()).toBe(true)
        expect(MIDIMappingPreset.parse(JSON.stringify({version: 1, mappings: [{...entry, controlId: 128}]})).isEmpty()).toBe(true)
        expect(MIDIMappingPreset.parse(JSON.stringify({version: 1, mappings: [{...entry, controlId: 7}]})).nonEmpty()).toBe(true)
        expect(MIDIMappingPreset.parse(JSON.stringify({version: 1, mappings: [{...entry, controlId: 7.5}]})).isEmpty()).toBe(true)
        expect(MIDIMappingPreset.parse(JSON.stringify({version: 1, mappings: [{...entry, controlId: 7, channel: 1.5}]})).isEmpty()).toBe(true)
        expect(MIDIMappingPreset.parse(JSON.stringify({version: 1, mappings: [{...entry, controlId: 7, takeover: 3}]})).isEmpty()).toBe(true)
        expect(MIDIMappingPreset.parse(JSON.stringify({version: 1, mappings: [{...entry, controlId: 7, encoding: 4}]})).isEmpty()).toBe(true)
        const {filterDeviceId: _, ...withoutFilter} = entry
        expect(MIDIMappingPreset.parse(JSON.stringify({version: 1, mappings: [{...withoutFilter, controlId: 7}]})).isEmpty()).toBe(true)
        const keyEntry = {...entry, controlId: 0, keyCode: "KeyQ", keyMode: 0}
        expect(MIDIMappingPreset.parse(JSON.stringify({version: 2, mappings: [keyEntry]})).nonEmpty()).toBe(true)
        expect(MIDIMappingPreset.parse(JSON.stringify({version: 2, mappings: [{...keyEntry, keyMode: 2}]})).isEmpty()).toBe(true)
        expect(MIDIMappingPreset.parse(JSON.stringify({version: 2, mappings: [{...keyEntry, keyCode: 7}]})).isEmpty()).toBe(true)
        expect(MIDIMappingPreset.parse(JSON.stringify({version: 2, mappings: [{...entry, controlId: 7}]})).isEmpty()).toBe(true)
    })

    it("imports all mappings as one undo step", async () => {
        const {project} = await createMappedProject()
        const preset = MIDIMappingPreset.create(project)
        const other = await createProject()
        addTape(other)
        addTape(other, "Second")
        const second = MIDIMappingPreset.create(project).mappings[0]
        const twoEntries: MIDIMappingPreset = {version: 2, mappings: [...preset.mappings, {...second, address: "", unit: "Second", owner: "Second"}]}
        expect(MIDIMappingPreset.apply(other, twoEntries)).toEqual({imported: 2, replaced: 0, skipped: 0})
        expect(other.midiLearning.numberOfConnections).toBe(2)
        other.editing.undo()
        expect(other.midiLearning.numberOfConnections).toBe(0)
    })

    it("keeps the device filter", async () => {
        const {project} = await createMappedProject()
        project.editing.modify(() => {
            const box = project.midiLearning.controllerBoxes()[0]
            box.filterDeviceId.setValue("device-a")
        })
        const preset = MIDIMappingPreset.parse(JSON.stringify(MIDIMappingPreset.create(project))).unwrap("parse")
        const other = await createProject()
        addTape(other)
        MIDIMappingPreset.apply(other, preset)
        const box = other.midiLearning.controllerBoxes()[0]
        expect(box.filterDeviceId.getValue()).toBe("device-a")
    })
})
