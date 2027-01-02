import {afterEach, beforeEach, describe, expect, it} from "vitest"
import {asInstanceOf, isDefined, Option, Terminable, Terminator, UUID} from "@opendaw/lib-std"
import {InstrumentFactories, ProjectSkeleton, BoxAdapter} from "@opendaw/studio-adapters"
import {ClassicWaveform} from "@opendaw/lib-dsp"
import {
    AudioEffectCompositeBox, AudioEffectCompositeCellBox, AudioFileBox, AuxSendBox, DelayDeviceBox,
    GrooveShuffleBox, LfoModulatorBox, MIDIControllerBox, ModulationBox, PlayfieldDeviceBox, PlayfieldSampleBox, UserInterfaceBox, VaporisateurDeviceBox
} from "@opendaw/studio-boxes"
import type {ProjectEnv} from "../project/ProjectEnv"
import type {Project} from "../project/Project"

// jsdom lacks AudioWorkletNode, which EngineWorklet extends at module-eval time.
if (!isDefined(Reflect.get(globalThis, "AudioWorkletNode"))) {
    Reflect.set(globalThis, "AudioWorkletNode", class {})
}

const createEnv = (): ProjectEnv => ({
    audioContext: undefined,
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

// full value on controller 7, channel 1
const turn = (project: Project) => project.midiLearning.receive(new Uint8Array([0xB0, 7, 127]), "x-touch")

const putOutputVolume = async (project: Project) => {
    const {GlobalMIDIMappings} = await import("./GlobalMIDIMappings")
    const {MIDITakeover} = await import("./MIDITakeover")
    const {MIDIEncoding} = await import("./MIDIEncoding")
    const adapter = project.parameterFieldAdapters.get(project.primaryAudioUnitBox.volume.address)
    const slot = GlobalMIDIMappings.slotOf(project, adapter).unwrap("slot")
    GlobalMIDIMappings.put({
        slot, parameter: adapter.name, deviceId: "", filterDeviceId: "", channel: 0, controlId: 7,
        min: 0.0, max: 1.0, takeover: MIDITakeover.Jump, encoding: MIDIEncoding.Absolute
    })
    return {GlobalMIDIMappings, slot}
}

type Synth = [name: string, wave: ClassicWaveform]

const createSynths = async (...synths: ReadonlyArray<Synth>) => {
    const project = await createProject()
    const tracks = project.editing.modify(() => synths.map(([name, wave]) => {
        const {audioUnitBox, instrumentBox} = project.api.createInstrument(InstrumentFactories.Vaporisateur, {name})
        const device = asInstanceOf(instrumentBox, VaporisateurDeviceBox)
        device.oscillators.fields()[0].waveform.setValue(wave)
        return {volume: audioUnitBox.volume, device}
    })).unwrap("createSynths")
    return {project, tracks}
}

// maps controller 7 to the volume of the given track
const learnVolume = async (synths: ReadonlyArray<Synth>, index: number) => {
    const {project, tracks} = await createSynths(...synths)
    const {GlobalMIDIMappings} = await import("./GlobalMIDIMappings")
    const {MIDITakeover} = await import("./MIDITakeover")
    const {MIDIEncoding} = await import("./MIDIEncoding")
    const adapter = project.parameterFieldAdapters.get(tracks[index].volume.address)
    GlobalMIDIMappings.put({
        slot: GlobalMIDIMappings.slotOf(project, adapter).unwrap("slot"),
        parameter: adapter.name, deviceId: "", filterDeviceId: "", channel: 0, controlId: 7,
        min: 0.0, max: 1.0, takeover: MIDITakeover.Jump, encoding: MIDIEncoding.Absolute
    })
}

// which tracks the controller moved
const turned = async (synths: ReadonlyArray<Synth>) => {
    const {project, tracks} = await createSynths(...synths)
    const before = tracks.map(({volume}) => volume.getValue())
    turn(project)
    return tracks.map(({volume}, index) => volume.getValue() !== before[index])
}

const {sine, saw, square} = ClassicWaveform

describe("GlobalMIDIMappings track matching", () => {
    beforeEach(() => localStorage.clear())
    afterEach(() => lifecycle.terminate())

    it("takes the instrument name before wave shape and position", async () => {
        await learnVolume([["Lead", saw], ["Bass", square]], 1)
        expect(await turned([["Bass", sine], ["Pad", square]])).toEqual([true, false])
    })

    it("takes the wave shape before the position when no name matches", async () => {
        await learnVolume([["Lead", saw], ["Bass", square]], 1)
        expect(await turned([["Pluck", square], ["Pad", sine]])).toEqual([true, false])
    })

    it("prefers the saved position among equal wave shapes", async () => {
        await learnVolume([["Lead", saw], ["Bass", square]], 1)
        expect(await turned([["Pluck", square], ["Pad", square]])).toEqual([false, true])
    })

    it("falls back to the position", async () => {
        await learnVolume([["Lead", saw], ["Bass", square]], 1)
        expect(await turned([["Pluck", saw], ["Pad", sine]])).toEqual([false, true])
    })

    it("stays on a track whose wave shape changes", async () => {
        await learnVolume([["Bass", square]], 0)
        const {GlobalMIDIMappings} = await import("./GlobalMIDIMappings")
        const [volume] = GlobalMIDIMappings.list()
        const source = await createSynths(["Bass", square])
        const panning = source.project.rootBoxAdapter.audioUnits.adapters()[0].box.panning
        const slot = GlobalMIDIMappings.slotOf(source.project,
            source.project.parameterFieldAdapters.get(panning.address)).unwrap("slot")
        GlobalMIDIMappings.put({...volume, slot, controlId: 8})
        const {project, tracks} = await createSynths(["Pad", sine], ["Pluck", square])
        turn(project)
        project.editing.modify(() => tracks[1].device.oscillators.fields()[0].waveform.setValue(saw))
        project.midiLearning.receive(new Uint8Array([0xB0, 8, 127]), "x-touch")
        const pannings = project.rootBoxAdapter.audioUnits.adapters()
            .filter(unit => unit.label !== "Output").map(unit => unit.box.panning.getValue())
        expect(pannings).toEqual([0, 1])
    })
})

describe("GlobalMIDIMappings", () => {
    beforeEach(() => localStorage.clear())
    afterEach(() => lifecycle.terminate())

    it("drives the same position in another project", async () => {
        await putOutputVolume(await createProject())
        const other = await createProject()
        const before = other.primaryAudioUnitBox.volume.getValue()
        turn(other)
        expect(other.primaryAudioUnitBox.volume.getValue()).toBeGreaterThan(before)
        expect(other.midiLearning.numberOfConnections).toBe(0)
    })

    it("yields to a mapping of the project using the same controller", async () => {
        const project = await createProject()
        await putOutputVolume(project)
        const {midiControllers} = asInstanceOf(project.rootBox.users.pointerHub.incoming()[0].box, UserInterfaceBox)
        project.editing.modify(() => MIDIControllerBox.create(project.boxGraph, UUID.generate(), box => {
            box.controllers.refer(midiControllers)
            box.parameter.refer(project.primaryAudioUnitBox.panning)
            box.controlId.setValue(7)
        }))
        const before = project.primaryAudioUnitBox.volume.getValue()
        turn(project)
        expect(project.primaryAudioUnitBox.volume.getValue()).toBe(before)
    })

    it("finds nothing where the project has no such track or another device", async () => {
        const project = await createProject()
        const {GlobalMIDIMappings, slot} = await putOutputVolume(project)
        expect(GlobalMIDIMappings.resolve(project, {...slot, position: 3, name: ""}).isEmpty()).toBe(true)
        expect(GlobalMIDIMappings.resolve(project, {...slot, boxName: "OtherBox"}).isEmpty()).toBe(true)
    })

    it("finds and replaces the copy of a setting after its track has moved", async () => {
        const project = await createProject()
        const {GlobalMIDIMappings, slot} = await putOutputVolume(project)
        const moved = {...slot, position: 3}
        expect(GlobalMIDIMappings.entriesOf(project, moved).length).toBe(1)
        GlobalMIDIMappings.save(project, {...GlobalMIDIMappings.list()[0], slot: moved, controlId: 9})
        expect(GlobalMIDIMappings.list().map(entry => entry.controlId)).toEqual([9])
    })

    it("lists the mappings in effect, leaving out those the project overrides", async () => {
        const project = await createProject()
        await putOutputVolume(project)
        expect(project.midiLearning.globalMappings().map(({entry}) => entry.controlId)).toEqual([7])
        const {midiControllers} = asInstanceOf(project.rootBox.users.pointerHub.incoming()[0].box, UserInterfaceBox)
        project.editing.modify(() => MIDIControllerBox.create(project.boxGraph, UUID.generate(), box => {
            box.controllers.refer(midiControllers)
            box.parameter.refer(project.primaryAudioUnitBox.panning)
            box.controlId.setValue(7)
        }))
        expect(project.midiLearning.globalMappings()).toEqual([])
    })

    it("keeps a mapping in this project only", async () => {
        const project = await createProject()
        const {GlobalMIDIMappings} = await putOutputVolume(project)
        const [{entry, adapter}] = project.midiLearning.globalMappings()
        project.midiLearning.keepInProjectOnly(entry, adapter.field)
        expect(GlobalMIDIMappings.list()).toEqual([])
        expect(project.midiLearning.controllerBoxes().map(box => box.controlId.getValue())).toEqual([7])
    })

    it("switches a forgotten setting off in this project only", async () => {
        const project = await createProject()
        const {GlobalMIDIMappings} = await putOutputVolume(project)
        const {address} = project.primaryAudioUnitBox.volume
        project.midiLearning.forgetMidiConnection(address)
        expect(project.midiLearning.hasMidiConnection(address)).toBe(false)
        const before = project.primaryAudioUnitBox.volume.getValue()
        turn(project)
        expect(project.primaryAudioUnitBox.volume.getValue()).toBe(before)
        expect(GlobalMIDIMappings.list().length).toBe(1)
        const other = await createProject()
        expect(other.midiLearning.hasMidiConnection(other.primaryAudioUnitBox.volume.address)).toBe(true)
        project.midiLearning.switchOn(GlobalMIDIMappings.list()[0])
        expect(project.midiLearning.hasMidiConnection(address)).toBe(true)
    })

    it("switches a global mapping off and on again in this project", async () => {
        const project = await createProject()
        await putOutputVolume(project)
        const {GlobalMIDIMappings} = await import("./GlobalMIDIMappings")
        const [entry] = GlobalMIDIMappings.list()
        expect(project.midiLearning.isInUse(entry)).toBe(true)
        project.midiLearning.switchOff(entry)
        expect([project.midiLearning.isInUse(entry), project.midiLearning.canSwitchOn(entry)]).toEqual([false, true])
        project.midiLearning.switchOn(entry)
        expect(project.midiLearning.isInUse(entry)).toBe(true)
    })

    it("forgets a removed mapping", async () => {
        const project = await createProject()
        const {GlobalMIDIMappings, slot} = await putOutputVolume(project)
        GlobalMIDIMappings.remove(slot)
        expect(GlobalMIDIMappings.list()).toEqual([])
    })
})

// builds a send, a layered effect and drum pads, and returns one parameter of each
const createNested = async (notes: ReadonlyArray<number>) => {
    const project = await createProject()
    const graph = project.boxGraph
    const fields = project.editing.modify(() => {
        const {audioUnitBox, instrumentBox} = project.api.createInstrument(InstrumentFactories.Playfield)
        const playfield = asInstanceOf(instrumentBox, PlayfieldDeviceBox)
        const send = AuxSendBox.create(graph, UUID.generate(), box => {
            box.audioUnit.refer(audioUnitBox.auxSends)
            box.targetBus.refer(project.primaryAudioBusBox.input)
        })
        const composite = AudioEffectCompositeBox.create(graph, UUID.generate(), box => {
            box.host.refer(audioUnitBox.audioEffects)
        })
        const layer = AudioEffectCompositeCellBox.create(graph, UUID.generate(), box => {
            box.composite.refer(composite.entries)
        })
        const delay = DelayDeviceBox.create(graph, UUID.generate(), box => box.host.refer(layer.audioEffects))
        const file = AudioFileBox.create(graph, UUID.generate())
        const pads = notes.map(note => PlayfieldSampleBox.create(graph, UUID.generate(), box => {
            box.device.refer(playfield.samples)
            box.file.refer(file)
            box.index.setValue(note)
        }))
        const lfo = LfoModulatorBox.create(graph, UUID.generate(), box => box.collection.refer(project.rootBox.modulators))
        const modulation = ModulationBox.create(graph, UUID.generate(), box => {
            box.source.refer(lfo.assignments)
            box.target.refer(delay.feedback)
        })
        const groove = asInstanceOf(project.rootBox.groove.targetVertex.unwrap("groove").box, GrooveShuffleBox)
        return {
            send: send.sendGain, layer: layer.gain, effect: delay.wet, pad: pads[pads.length - 1].pitch,
            modulator: lfo.phase, depth: modulation.depth, groove: groove.amount
        }
    }).unwrap("createNested")
    return {project, fields}
}

describe("GlobalMIDIMappings nested settings", () => {
    beforeEach(() => localStorage.clear())
    afterEach(() => lifecycle.terminate())

    for (const name of ["send", "layer", "effect", "pad", "modulator", "depth", "groove"] as const) {
        it(`finds the same ${name} in another project`, async () => {
            const {GlobalMIDIMappings} = await import("./GlobalMIDIMappings")
            const source = await createNested([36, 38])
            const {address} = source.fields[name]
            source.project.boxAdapters.adapterFor(source.fields[name].box,
                (_adapter: unknown): _adapter is BoxAdapter => true)
            const slot = GlobalMIDIMappings.slotOf(source.project,
                source.project.parameterFieldAdapters.get(address)).unwrap("slot")
            // the other project has one more pad in front, the pad is found by its note
            const other = await createNested([35, 36, 38])
            const found = GlobalMIDIMappings.resolve(other.project, slot).unwrap("resolved")
            expect(found.adapter.address.toString()).toBe(other.fields[name].address.toString())
        })
    }
})

describe("GlobalMIDIMappings behave like mappings of the project", () => {
    beforeEach(() => localStorage.clear())
    afterEach(() => lifecycle.terminate())

    const midiSources = (project: Project) => {
        const sources = new Set<string>()
        lifecycle.own(project.parameterFieldAdapters.get(project.primaryAudioUnitBox.volume.address)
            .catchupAndSubscribeControlSources({
                onControlSourceAdd: source => sources.add(source),
                onControlSourceRemove: source => sources.delete(source)
            }))
        return sources
    }

    it("marks the setting as MIDI controlled without a controller being turned", async () => {
        const project = await createProject()
        const sources = midiSources(project)
        let changes = 0
        lifecycle.own(project.midiLearning.subscribeChanges(() => changes++))
        await putOutputVolume(project)
        await Promise.resolve()
        expect(sources.has("midi")).toBe(true)
        expect(changes).toBeGreaterThan(0)
        project.midiLearning.forgetMidiConnection(project.primaryAudioUnitBox.volume.address)
        await Promise.resolve()
        expect(sources.has("midi")).toBe(false)
    })

    it("stays marked when the mapping moves into the project", async () => {
        const project = await createProject()
        await putOutputVolume(project)
        const sources = midiSources(project)
        const [{entry, adapter}] = project.midiLearning.globalMappings()
        project.midiLearning.keepInProjectOnly(entry, adapter.field)
        await Promise.resolve()
        expect(sources.has("midi")).toBe(true)
    })

    it("keeps how the setting is mapped when another controller is learned", async () => {
        const project = await createProject()
        const {GlobalMIDIMappings} = await putOutputVolume(project)
        GlobalMIDIMappings.put({...GlobalMIDIMappings.list()[0], min: 0.25, max: 0.5})
        project.midiLearning.mapMode.setValue(true)
        project.midiLearning.mapTarget.wrap(project.primaryAudioUnitBox.volume)
        project.midiLearning.receive(new Uint8Array([0xB0, 9, 127]), "x-touch")
        const [box] = project.midiLearning.controllerBoxes()
        expect([box.controlId.getValue(), box.min.getValue(), box.max.getValue()]).toEqual([9, 0.25, 0.5])
    })

    it("exports them with the mappings of the project", async () => {
        const project = await createProject()
        await putOutputVolume(project)
        const {MIDIMappingPreset} = await import("./MIDIMappingPreset")
        expect(MIDIMappingPreset.create(project).mappings.map(({controlId}) => controlId)).toEqual([7])
    })
})
