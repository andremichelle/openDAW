import {beforeAll, beforeEach, describe, expect, it, vi} from "vitest"
import {asInstanceOf, isInstanceOf, Option, Terminable, UUID} from "@opendaw/lib-std"
import {PPQN} from "@opendaw/lib-dsp"
import {Box, BoxEditing} from "@opendaw/lib-box"
import {NoteEventBox, NoteEventCollectionBox, NoteRegionBox, TrackBox, WclapInstrumentBox, WclapParameterBox, WerkstattDeviceBox, WerkstattParameterBox} from "@opendaw/studio-boxes"
import {Devices, InstrumentFactories, ProjectSkeleton} from "@opendaw/studio-adapters"
import type {ProjectEnv} from "@opendaw/studio-core"

// studio-core extends browser classes when it loads
const load = async () => {
    vi.stubGlobal("AudioWorkletNode", class {})
    const [{EffectFactories, Project}, {ProjectHistory}] = await Promise.all([import("@opendaw/studio-core"), import("./ProjectHistory")])
    return {EffectFactories, Project, ProjectHistory}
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

const setup = ({Project, ProjectHistory}: Awaited<ReturnType<typeof load>>) => {
    const project = Project.fromSkeleton(createEnv(), ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false}))
    const {editing, boxGraph} = project
    const read = () => ProjectHistory.read(project)
    const texts = () => read().steps.map(({text}) => text)
    const addInstrument = () => editing.modify(() => project.api.createInstrument(InstrumentFactories.Vaporisateur)).unwrap()
    const addRegion = (trackBox: TrackBox, position: number = PPQN.Bar, duration: number = PPQN.Bar) => editing.modify(() => {
        const events = NoteEventCollectionBox.create(boxGraph, UUID.generate())
        return NoteRegionBox.create(boxGraph, UUID.generate(), box => {
            box.regions.refer(trackBox.regions)
            box.events.refer(events.owners)
            box.position.setValue(position)
            box.duration.setValue(duration)
            box.loopDuration.setValue(duration)
        })
    }).unwrap()
    // as the note editor does it: the new note becomes the only selected one, the step closes on release
    const drawNote = (region: NoteRegionBox, pitch: number, position: number, duration: number = PPQN.SemiQuaver) => {
        const events = region.events.targetVertex.unwrap().box.asBox(NoteEventCollectionBox)
        const note = editing.modify(() => {
            const box = NoteEventBox.create(boxGraph, UUID.generate(), box => {
                box.events.refer(events.events)
                box.pitch.setValue(pitch)
                box.position.setValue(position)
                box.duration.setValue(PPQN.SemiQuaver)
            })
            project.selection.deselectAll()
            project.selection.select(box)
            return box
        }, false).unwrap()
        if (duration !== PPQN.SemiQuaver) {editing.modify(() => note.duration.setValue(duration), false)}
        editing.mark()
        return note
    }
    const setParameter = (box: Box, name: string, path: string, ...values: ReadonlyArray<number>) => {
        project.boxAdapters.adapterFor(box, Devices.isAny)
        const adapter = project.parameterFieldAdapters.adapters().find(({name: other, field}) => other === name
            && UUID.equals(field.address.uuid, box.address.uuid) && field.debugPath.includes(path))
        values.forEach(value => editing.modify(() => adapter?.setValue(value), false))
        editing.mark()
    }
    return {project, editing, read, texts, addInstrument, addRegion, drawNote, setParameter}
}

describe("ProjectHistory", () => {
    let modules: Awaited<ReturnType<typeof load>>
    let context: { current: ReturnType<typeof setup> }
    beforeAll(async () => {modules = await load()})
    beforeEach(() => {context = {current: setup(modules)}})

    it("starts empty", () => expect(context.current.read()).toEqual({steps: [], complete: true}))

    it("tells the steps of a small loop", () => {
        const {project, editing, read, addInstrument, addRegion, drawNote, setParameter} = context.current
        const {audioUnitBox, instrumentBox, trackBox} = addInstrument()
        const region = addRegion(trackBox, 0)
        ;[60, 63, 67].forEach(pitch => drawNote(region, pitch, PPQN.SemiQuaver * 2))
        editing.modify(() => region.duration.setValue(PPQN.Bar * 4))
        editing.modify(() => project.timelineBox.loopArea.enabled.setValue(!project.timelineBox.loopArea.enabled.getValue()))
        setParameter(instrumentBox, "Sustain", "", 0.4, 0.2, 0.0)
        editing.modify(() => {modules.EffectFactories.AudioNamed.Delay.create(project, audioUnitBox.audioEffects, 0)})
        const {steps, complete} = read()
        expect(complete).toBe(true)
        expect(steps.map(({text}) => text)).toEqual([
            'Add the instrument "Vaporisateur"',
            'Create a note region at bar 1 on "Vaporisateur"',
            'Draw a C minor chord at bar 1, beat 1, sixteenth 3 in the note region on "Vaporisateur"',
            'Change the length of the note region on "Vaporisateur" to 4 bars',
            expect.stringMatching(/^Turn the loop (on|off)$/),
            'Set "Sustain" of "Vaporisateur" to 0.0 %',
            'Add the effect "Delay" to "Vaporisateur"'
        ])
        expect(steps[2].parts).toEqual(["C3", "D#3", "G3"].map(name => `Draw a ${name} at bar 1, beat 1, sixteenth 3, 1/16 long`))
    })

    it("tells the length of a new region only when it is not the default of one bar", () => {
        const {project, editing, texts, addInstrument, addRegion} = context.current
        const {trackBox} = addInstrument()
        addRegion(trackBox, 0)
        addRegion(trackBox, PPQN.Bar, PPQN.Bar * 2)
        addRegion(trackBox, PPQN.Bar * 3, PPQN.Quarter * 3)
        expect(texts().slice(1)).toEqual(['Create a note region at bar 1 on "Vaporisateur"',
            'Create a note region at bar 2, 2 bars long on "Vaporisateur"',
            'Create a note region at bar 4, 3 beats long on "Vaporisateur"'])
        const before = texts()
        editing.modify(() => project.timelineBoxAdapter.signatureTrack.changeSignature(3, 4))
        // the older steps keep the bar length of their time
        expect(texts().slice(0, before.length)).toEqual(before)
        addRegion(trackBox, PPQN.Quarter * 18, PPQN.Quarter * 3)
        expect(texts().at(-1)).not.toContain("long")
        addRegion(trackBox, PPQN.Quarter * 24, PPQN.Bar)
        expect(texts().at(-1)).toContain("long")
    })

    it("describes a step as it was then, not as the project is now", () => {
        const {project, editing, texts, addInstrument, addRegion, drawNote, setParameter} = context.current
        const {audioUnitBox, instrumentBox, trackBox} = addInstrument()
        const region = addRegion(trackBox)
        drawNote(region, 60, 0)
        setParameter(instrumentBox, "Sustain", "", 0.0)
        editing.modify(() => {
            region.position.setValue(PPQN.Bar * 7)
            region.duration.setValue(PPQN.Bar * 3)
        })
        editing.modify(() => instrumentBox.label.setValue("Bass"))
        const before = texts()
        expect(before.slice(0, 4)).toEqual(['Add the instrument "Vaporisateur"',
            'Create a note region at bar 2 on "Vaporisateur"',
            'Draw a C3 at bar 2, 1/16 long in the note region on "Vaporisateur"',
            'Set "Sustain" of "Vaporisateur" to 0.0 %'])
        expect(before[5]).toBe('Rename "Vaporisateur" to "Bass"')
        editing.modify(() => project.api.deleteAudioUnit(audioUnitBox))
        expect(texts().slice(0, before.length)).toEqual(before)
    })

    it("leaves the project and its history alone", () => {
        const {project, editing, read, addInstrument, addRegion, drawNote} = context.current
        drawNote(addRegion(addInstrument().trackBox), 60, 0)
        const checksum = project.boxGraph.checksum()
        const history = asInstanceOf(editing, BoxEditing).history
        read()
        expect(project.boxGraph.checksum()).toEqual(checksum)
        expect(asInstanceOf(editing, BoxEditing).history).toEqual(history)
        expect(editing.canRedo()).toBe(false)
    })

    it("follows undo and redo", () => {
        const {editing, read, addInstrument, addRegion, drawNote} = context.current
        const region = addRegion(addInstrument().trackBox)
        ;[60, 63, 67].forEach(pitch => drawNote(region, pitch, 0))
        const complete = read()
        const last = [0, 1, 2, 3, 4].map(() => {
            editing.undo()
            return read().steps.at(-1)?.text
        })
        expect(last).toEqual(['Draw a D#3 at bar 2, 1/16 long in the note region on "Vaporisateur"',
            'Draw a C3 at bar 2, 1/16 long in the note region on "Vaporisateur"',
            'Create a note region at bar 2 on "Vaporisateur"', 'Add the instrument "Vaporisateur"', undefined])
        ;[0, 1, 2, 3, 4].forEach(() => editing.redo())
        expect(read()).toEqual(complete)
    })

    it("reads a step that is still open, and a drawn note with its final length", () => {
        const {editing, project, texts, addInstrument, addRegion, drawNote} = context.current
        drawNote(addRegion(addInstrument().trackBox), 60, 0, PPQN.Bar)
        expect(texts()[2]).toContain("1 bar long")
        editing.modify(() => project.timelineBox.bpm.setValue(99), false)
        expect(texts()[3]).toContain("99")
    })

    it("counts a value changed twice in a row once, and not at all when it is back", () => {
        const {editing, project, texts} = context.current
        const start = project.timelineBox.bpm.getValue()
        editing.modify(() => project.timelineBox.bpm.setValue(99))
        editing.modify(() => project.timelineBox.bpm.setValue(122))
        expect(texts()).toHaveLength(1)
        expect(texts()[0]).toContain("122")
        editing.modify(() => project.timelineBox.bpm.setValue(start))
        expect(texts()).toEqual([])
    })

    it("drops what was made and deleted right after", () => {
        const {editing, texts, addInstrument, addRegion, drawNote} = context.current
        const region = addRegion(addInstrument().trackBox)
        const before = texts()
        const note = drawNote(region, 60, 0)
        editing.modify(() => note.delete())
        expect(texts()).toEqual(before)
    })

    it("tells a deletion that also takes something older, and none of what was made and deleted in a row", () => {
        const {project, editing, texts, addInstrument, addRegion, drawNote, setParameter} = context.current
        const {audioUnitBox, trackBox} = addInstrument()
        const region = addRegion(trackBox)
        drawNote(region, 60, 0)
        editing.modify(() => project.api.deleteAudioUnit(audioUnitBox))
        expect(texts()).toEqual([])
        const {audioUnitBox: second, instrumentBox, trackBox: lane} = addInstrument()
        setParameter(instrumentBox, "Sustain", "", 0.0)
        addRegion(lane)
        editing.modify(() => project.api.deleteAudioUnit(second))
        expect(texts()).toEqual(['Add the instrument "Vaporisateur"', expect.stringContaining("Sustain"),
            expect.stringContaining("Create a note region"), "Delete the track"])
    })

    it("tells the deletion of two regions of which only the last one is new", () => {
        const {editing, texts, addInstrument, addRegion, setParameter} = context.current
        const {instrumentBox, trackBox} = addInstrument()
        const first = addRegion(trackBox, 0)
        setParameter(instrumentBox, "Sustain", "", 0.0)
        const second = addRegion(trackBox, PPQN.Bar)
        editing.modify(() => [first, second].forEach(region => region.delete()))
        expect(texts()).toHaveLength(5)
        expect(texts().at(-1)).toBe("Delete the note region")
    })

    it("counts bars and beats in the signature of the project", () => {
        const {project, editing, texts, read, addInstrument, addRegion, drawNote} = context.current
        const {trackBox} = addInstrument()
        editing.modify(() => project.timelineBoxAdapter.signatureTrack.changeSignature(3, 4))
        const bar = PPQN.Quarter * 3
        const region = addRegion(trackBox, bar * 4, bar * 2)
        expect(texts().at(-1)).toBe('Create a note region at bar 5, 2 bars long on "Vaporisateur"')
        drawNote(region, 60, PPQN.Quarter, bar)
        expect(texts().at(-1)).toContain("Draw a C3 at bar 5, beat 2, 1 bar long")
        ;[64, 67, 71].forEach(pitch => drawNote(region, pitch, bar))
        expect(read().steps.at(-1)?.text).toContain("chord at bar 6")
    })

    it("does not count the parameters a plugin makes itself", () => {
        const {project, editing, texts} = context.current
        const {instrumentBox, audioUnitBox} = editing.modify(() => project.api.createAnyInstrument(InstrumentFactories.Wclap)).unwrap()
        const {boxGraph} = project
        if (!isInstanceOf(instrumentBox, WclapInstrumentBox)) {throw new Error("no plugin")}
        boxGraph.beginTransaction()
        WclapParameterBox.create(boxGraph, UUID.generate(), box => {
            box.owner.refer(instrumentBox.parameters)
            box.max.setValue(1)
        })
        boxGraph.endTransaction()
        editing.modify(() => project.api.deleteAudioUnit(audioUnitBox))
        expect(texts()).toEqual([])
    })

    it("tells that a parameter of a script was removed", () => {
        const {project, editing, texts, addInstrument} = context.current
        const {audioUnitBox} = addInstrument()
        const parameter = editing.modify(() => {
            const box = asInstanceOf(project.api.insertEffect(audioUnitBox.audioEffects,
                modules.EffectFactories.AudioNamed.Werkstatt), WerkstattDeviceBox)
            return WerkstattParameterBox.create(project.boxGraph, UUID.generate(), param => param.owner.refer(box.parameters))
        }).unwrap()
        const before = texts().length
        editing.modify(() => parameter.delete())
        expect(texts()).toHaveLength(before + 1)
        expect(texts().at(-1)).toContain("Delete")
    })

    it("reads an import of many thousand notes", () => {
        const {project, editing, read, addInstrument, addRegion} = context.current
        const {trackBox} = addInstrument()
        const region = addRegion(trackBox)
        editing.modify(() => {
            for (let index = 0; index < 9000; index++) {
                project.api.createNoteEvent({owner: region, position: index * 60, duration: 60, pitch: 40 + index % 2})
            }
        })
        expect(read().steps).toHaveLength(9002)
    }, 60_000)

    it("names chords by their root and groups repeated hits", () => {
        const {read, addInstrument, addRegion, drawNote} = context.current
        const region = addRegion(addInstrument().trackBox, 0)
        ;[63, 67, 72].forEach(pitch => drawNote(region, pitch, 0))
        ;[65, 69, 72, 75].forEach(pitch => drawNote(region, pitch, PPQN.Quarter * 2))
        ;[0, 1, 2, 3].forEach(beat => drawNote(region, 36, beat * PPQN.Quarter))
        const steps = read().steps.slice(2)
        const place = ' in the note region on "Vaporisateur"'
        expect(steps.map(({text}) => text)).toEqual([`Draw a C minor chord at bar 1${place}`,
            `Draw an F dominant 7th chord at bar 1, beat 3${place}`, `Draw 4 C1 notes${place}`])
        expect(steps[2].parts).toHaveLength(4)
    })

    it("says which of two equally named parameters was set", () => {
        const {texts, addInstrument, setParameter} = context.current
        const {instrumentBox} = addInstrument()
        setParameter(instrumentBox, "Octave", "oscillators/1", -2)
        setParameter(instrumentBox, "Octave", "oscillators/0", 1)
        expect(texts().slice(1)).toEqual(['Set "Octave" of oscillator 2 in "Vaporisateur" to -2 oct',
            'Set "Octave" of oscillator 1 in "Vaporisateur" to 1 oct'])
    })

    it("ignores the selection", () => {
        const {project, texts, addInstrument, addRegion} = context.current
        const region = addRegion(addInstrument().trackBox)
        const before = texts()
        project.selection.select(region)
        expect(texts()).toEqual(before)
    })

    it("says so when older steps cannot be read, and keeps the newer ones", () => {
        const {project, editing, read, addInstrument, addRegion} = context.current
        const region = addRegion(addInstrument().trackBox)
        editing.modify(() => region.mute.setValue(true))
        project.boxGraph.beginTransaction()
        region.delete()
        project.boxGraph.endTransaction()
        editing.modify(() => project.timelineBox.bpm.setValue(99))
        const {steps, complete} = read()
        expect(complete).toBe(false)
        expect(steps.at(-1)?.text).toContain("99")
        expect(project.boxGraph.inTransaction()).toBe(false)
    })
})
