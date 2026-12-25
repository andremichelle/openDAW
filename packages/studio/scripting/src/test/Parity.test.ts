import {beforeAll, describe, expect, it} from "vitest"
import {ArrayField, Box, Field, ObjectField, PointerField, PrimitiveField} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {createFixture, installStockScripts} from "./Fixture"
import {Fields} from "../impl/Fields"
import {Facade} from "../impl/Common"
import {AudioEffects, Instruments, MIDIEffects} from "../Api"

const collectFields = (vertex: Box | Field, path: string, into: Array<[string, PrimitiveField<any, any>]>): void => {
    vertex.fields().forEach(field => {
        if (field.deprecated) {return}
        const name = path.length === 0 ? field.fieldName : `${path}.${field.fieldName}`
        if (field instanceof PrimitiveField) {
            into.push([name, field])
        } else if (field instanceof ObjectField || field instanceof ArrayField) {
            collectFields(field, name, into)
        }
    })
}

const boundFields = (facade: object): Set<PrimitiveField<any, any>> =>
    new Set(Fields.paths(facade).map(path => Fields.resolve(facade, path).unwrap()))

const structural = new Set(["index", "host", "version", "label", "icon", "enabled", "minimized", "code"])

const assertMirrored = (facade: object, unused: ReadonlyArray<string> = []) => {
    const box = (facade as Facade).box
    const fields: Array<[string, PrimitiveField<any, any>]> = []
    collectFields(box, "", fields)
    const bound = boundFields(facade)
    const missingAutomatable = fields
        .filter(([name, field]) => field.pointerRules.accepts.includes(Pointers.Automation) && !bound.has(field) && !unused.includes(name))
        .map(([name]) => name)
    expect(missingAutomatable, `${box.name} automatable fields not mirrored`).toEqual([])
    const missingPlain = fields
        .filter(([name, field]) => !bound.has(field) && !structural.has(name.split(".").pop() ?? name))
        .map(([name]) => name)
    return missingPlain
}

describe("Schema parity", () => {
    beforeAll(installStockScripts)
    it("mirrors every automatable instrument parameter", () => {
        const {project} = createFixture()
        const keys: ReadonlyArray<keyof Instruments> = ["Vaporisateur", "Bernstein", "Playfield", "Nano", "Sampler", "Soundfont", "MIDIOutput", "Tape", "Neon", "Tubular", "Surgeon", "Cubed", "Didgeridoo", "Handpan", "Kessel", "Klangkreis", "Knarz", "Murmel", "Obertongesang", "Schnipsel", "Wumms", "Zappel", "Guitar", "Apparat", "InstrumentComposite",
            "OpenDrumKick", "OpenDrumSnare", "OpenDrumClap", "OpenDrumTom", "OpenDrumRim", "OpenDrumHat", "OpenDrumShaker", "OpenDrumCymbal", "OpenDrumBell", "OpenDrumPerc"]
        const plain: Record<string, ReadonlyArray<string>> = {}
        keys.forEach(key => {plain[key] = assertMirrored(project.addInstrumentUnit(key).instrument)})
        expect(plain).toEqual({
            Vaporisateur: [],
            Playfield: [],
            Nano: [],
            Sampler: [],
            Soundfont: [],
            MIDIOutput: [],
            Tape: [],
            Neon: [],
            Tubular: ["voiceLoad"],
            Surgeon: ["pattern"], // read only, changed through select
            // patterns are exposed as CubedPattern objects (length + unpacked steps), not through the field binder
            Cubed: Array.from({length: 16}, (_, pattern) => [
                `patterns.${pattern}.length`,
                ...Array.from({length: 64}, (_, step) => `patterns.${pattern}.steps.${step}`)
            ]).flat(),
            // the pattern bits have no script API yet
            Kessel: Array.from({length: 16}, (_, pattern) => [
                `patterns.${pattern}.length`,
                ...Array.from({length: 32}, (_, step) => `patterns.${pattern}.steps.${step}`)
            ]).flat(),
            // the packed words of its sequences have no script API yet
            Knarz: Array.from({length: 8}, (_, pattern) => pattern).flatMap(pattern =>
                Array.from({length: 48}, (_, step) => `patterns.${pattern}.steps.${step}`)),
            Bernstein: [],
            Murmel: [],
            Didgeridoo: [],
            Handpan: [],
            Obertongesang: [],
            // the packed words of its steps have no script API yet
            Zappel: Array.from({length: 8}, (_, pattern) => pattern).flatMap(pattern =>
                Array.from({length: 144}, (_, step) => `patterns.${pattern}.steps.${step}`)),
            // the frequency its notes follow is set with the tunes, by the editor
            Klangkreis: ["root"],
            // the packed words of its sequences have no script API yet
            Schnipsel: Array.from({length: 16}, (_, pattern) => [
                ...Array.from({length: 10}, (_, part) => `patterns.${pattern}.steps.${part}`),
                `patterns.${pattern}.skipped`,
                ...Array.from({length: 128}, (_, index) => `patterns.${pattern}.motion.${index}`),
                ...Array.from({length: 40}, (_, index) => `patterns.${pattern}.sound.${index}`),
                ...Array.from({length: 10}, (_, part) => `patterns.${pattern}.sources.${part}`)
            ]).flat(),
            // the packed words of its sequences have no script API yet
            Wumms: Array.from({length: 16}, () => [["steps", 16], ["motion", 48], ["sound", 3]] as const).flatMap((lanes, pattern) =>
                lanes.flatMap(([lane, length]) => Array.from({length}, (_, index) => `patterns.${pattern}.${lane}.${index}`))),
            // slots are exposed as GuitarSlot objects with GuitarStep objects, the library index only names the slot in the editor
            Guitar: Array.from({length: 16}, (_, pattern) => [
                ...["stepKinds", "stepStrings", "stepVelocities", "stepSpeeds"]
                    .flatMap(lane => Array.from({length: 64}, (_, step) => `patterns.${pattern}.${lane}.${step}`)),
                `patterns.${pattern}.length`, `patterns.${pattern}.library`,
                ...Array.from({length: 64}, (_, step) => `patterns.${pattern}.stepBends.${step}`)
            ]).flat().concat(Array.from({length: 16}, (_, shape) => `shapes.${shape}`), Array.from({length: 6}, (_, note) => `notes.${note}`)),
            Apparat: [],
            InstrumentComposite: [],
            OpenDrumKick: [],
            OpenDrumSnare: [],
            OpenDrumClap: [],
            OpenDrumTom: [],
            OpenDrumRim: [],
            OpenDrumHat: [],
            OpenDrumShaker: [],
            OpenDrumCymbal: [],
            OpenDrumBell: [],
            OpenDrumPerc: []
        })
    })

    it("mirrors every automatable midi effect parameter", () => {
        const {project} = createFixture()
        const unit = project.addInstrumentUnit("Vaporisateur")
        const keys: ReadonlyArray<keyof MIDIEffects> = ["Arpeggio", "Pitch", "NoteFilter", "ScaleMatrix", "ChordKeys", "Velocity", "Zeitgeist", "Spielwerk", "FxBundler"]
        keys.forEach(key => expect(assertMirrored(unit.addMIDIEffect(key)), key).toEqual([]))
    })

    it("mirrors every automatable audio effect parameter", () => {
        const {project} = createFixture()
        const unit = project.addAuxUnit()
        const keys: ReadonlyArray<keyof AudioEffects> = [
            "Autotune", "Compressor", "Convolver", "Corrode", "Crusher", "DattorroReverb", "Delay", "Fold", "Gate", "Maximizer",
            "NeuralAmp", "Revamp", "Reverb", "StereoTool", "Tidal", "Vocoder", "Waveshaper", "Werkstatt",
            "Composite", "StereoSplit", "MidSideSplit", "FrequencySplit", "Sink", "FxBundler"
        ]
        const plain: Record<string, ReadonlyArray<string>> = {}
        keys.forEach(key => {plain[key] = assertMirrored(unit.addAudioEffect(key))})
        expect(plain).toEqual({
            Autotune: [], Compressor: [], Convolver: [], Corrode: [], Crusher: [], DattorroReverb: [], Delay: [], Fold: [],
            Gate: [], Maximizer: [], NeuralAmp: [], Revamp: [], Reverb: [], StereoTool: [], Tidal: [],
            Vocoder: ["modulatorSource"], Waveshaper: ["equation"], Werkstatt: [], Composite: [], StereoSplit: [], MidSideSplit: [], FrequencySplit: [],
            Sink: [], FxBundler: []
        })
    })

    it("mirrors playfield slots, composite entries, sends, modulators, units and timeline objects", () => {
        const {project} = createFixture()
        const unit = project.addInstrumentUnit("Playfield")
        const slot = unit.instrument.addSample({uuid: "0aab1f52-7d7a-4f0b-9c2d-3e6f7a8b9c0d", name: "x", duration: 1, bpm: 0, sample_rate: 1})
        expect(assertMirrored(slot)).toEqual([])
        const sampler = project.addInstrumentUnit("Sampler").instrument
        const zone = sampler.addZone({uuid: "1aab1f52-7d7a-4f0b-9c2d-3e6f7a8b9c0d", name: "x", duration: 1, bpm: 0, sample_rate: 1})
        expect(assertMirrored(zone)).toEqual([])
        expect(assertMirrored(sampler.groups[0])).toEqual([])
        expect(assertMirrored(sampler.modulations[0])).toEqual([])
        const entry = unit.addAudioEffect("Composite").addEntry()
        expect(assertMirrored(entry)).toEqual([])
        const bundler = unit.addAudioEffect("FxBundler")
        const macro = bundler.addMacro()
        expect(assertMirrored(macro)).toEqual([])
        expect(assertMirrored(macro.map(bundler.addAudioEffect("Delay"), "feedback"))).toEqual([])
        const layer = project.addInstrumentUnit("InstrumentComposite").instrument.addLayer("Nano")
        expect(assertMirrored(layer, ["exclude"])).toEqual(["exclude", "key"]) // Playfield pad fields
        const send = unit.addSend(project.addAuxUnit())
        expect(assertMirrored(send)).toEqual(["routing"])
        expect(assertMirrored(unit)).toEqual(["type"])
        expect(assertMirrored(project.addModulator("LFO"))).toEqual([])
        expect(assertMirrored(project.addModulator("Steps"))).toEqual([])
        expect(assertMirrored(project.addModulator("Random"))).toEqual([])
        expect(assertMirrored(project.addModulator("Macro"))).toEqual([])
        const region = unit.noteTracks[0].addRegion()
        expect(assertMirrored(region)).toEqual([])
        expect(assertMirrored(region.addEvent())).toEqual([])
        const clip = unit.noteTracks[0].addClip()
        expect(assertMirrored(clip)).toEqual([])
        expect(assertMirrored(project.addMarker())).toEqual([])
        expect(assertMirrored(project.groove)).toEqual([])
        const value = unit.addValueTrack(unit, "volume")
        expect(assertMirrored(value)).toEqual(["type", "regionHue"]) // the track colour is not scripted
        const valueRegion = value.addRegion()
        expect(assertMirrored(valueRegion)).toEqual([])
        expect(assertMirrored(valueRegion.addEvent())).toEqual(["interpolation"])
    })
})
