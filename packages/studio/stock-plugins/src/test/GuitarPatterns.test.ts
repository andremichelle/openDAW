import {describe, expect, it} from "vitest"
import {Option, panic, UUID} from "@opendaw/lib-std"
import {
    BoxGraph,
    Float32Field,
    InstrumentDeviceSchemaBox,
    Int32Field,
    PointerTypes,
    PrimitiveField
} from "@opendaw/lib-box"
import {AudioUnitBox, BoxIO} from "@opendaw/studio-boxes"
import {InstrumentFactories, PluginBoxes, PluginDevices, ProjectSkeleton} from "@opendaw/studio-adapters"
import {GuitarPatterns} from "../../../../../crates/stock-devices/device-guitar/editor/GuitarPatterns"

const numberOf = (box: InstrumentDeviceSchemaBox) => (path: string): PrimitiveField<number, PointerTypes> => {
    const field = PluginBoxes.fieldAt(box, path)
    return field instanceof Int32Field || field instanceof Float32Field ? field : panic(path)
}

// projects store the pattern index, so the original patterns must keep their positions
const OriginalNames = [
    "Down Quarters", "Down Eighths", "Down Up Eighths", "Pop", "Folk", "Island", "Sixteenths", "Ballad Strum",
    "Strum and Ring", "Two Bar Pop", "Rock Eighths", "Power Drive", "Gallop", "Punk", "Anthem", "Funk Sixteenths",
    "Funk Chops", "Motown", "Disco", "Soul Ballad", "Reggae", "One Drop", "Ska", "Rocksteady", "Bossa Nova", "Rumba",
    "Samba", "Son Montuno", "Tango", "Boom Chick", "Train Beat", "Waltz", "Two Step", "Travis", "Arpeggio Up",
    "Arpeggio Up Down", "Ballad Picking", "Pinch", "Six Eight", "Classical"
]

describe("GuitarPatterns", () => {
    it("keeps the original patterns at their indices", () => {
        expect(GuitarPatterns.Library.slice(0, OriginalNames.length).map(({name}) => name)).toEqual(OriginalNames)
        expect(GuitarPatterns.nameOf(GuitarPatterns.DefaultPattern)).toBe("Folk")
    })
    it("seeds sixteen different slots from the library", () => {
        expect(GuitarPatterns.SeedNames.length).toBe(GuitarPatterns.SlotCount)
        expect(new Set(GuitarPatterns.SeedNames).size).toBe(GuitarPatterns.SlotCount)
        GuitarPatterns.SeedNames.forEach(name =>
            expect(GuitarPatterns.Library.some(pattern => pattern.name === name), name).toBe(true))
        expect(GuitarPatterns.SeedNames[0]).toBe("Folk")
    })
    it("snapshot and apply round trip and clamp foreign values", () => {
        const boxGraph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        boxGraph.beginTransaction()
        const box = PluginDevices.createInstrument(boxGraph, "GuitarDeviceBox", UUID.generate())
        const [source, target] = [GuitarPatterns.slot(numberOf(box), 0), GuitarPatterns.slot(numberOf(box), 1)]
        GuitarPatterns.load(source, GuitarPatterns.DefaultPattern)
        GuitarPatterns.apply(target, GuitarPatterns.snapshot(source))
        expect(GuitarPatterns.snapshot(target)).toEqual(GuitarPatterns.snapshot(source))
        GuitarPatterns.apply(target, {kinds: [99], strings: [255], velocities: [-5], speeds: [500], bends: [7 | 2 << 3 | 5 << 15], length: 99, library: 9999})
        const clamped = GuitarPatterns.snapshot(target)
        expect([clamped.kinds[0], clamped.strings[0], clamped.velocities[0], clamped.speeds[0], clamped.bends[0]]).toEqual([GuitarPatterns.Chop, 63, 0, 100, 4 | 2 << 3 | 4 << 15])
        expect([clamped.kinds[1], clamped.length, clamped.library]).toEqual([GuitarPatterns.Rest, GuitarPatterns.StepCount, -1])
    })
    it("sets strokes and lengths like the editor and turns the slot custom", () => {
        const boxGraph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        boxGraph.beginTransaction()
        const pattern = GuitarPatterns.slot(numberOf(PluginDevices.createInstrument(boxGraph, "GuitarDeviceBox", UUID.generate())), 0)
        GuitarPatterns.load(pattern, GuitarPatterns.DefaultPattern)
        GuitarPatterns.setStroke(pattern, 0, GuitarPatterns.Pick)
        expect(pattern.strings[0].getValue()).toBe(0)
        expect(pattern.library.getValue()).toBe(-1)
        pattern.strings[0].setValue(0b001000)
        GuitarPatterns.setStroke(pattern, 0, GuitarPatterns.Down)
        expect(pattern.strings[0].getValue()).toBe(GuitarPatterns.AllStrings)
        pattern.strings[0].setValue(0b111100)
        GuitarPatterns.setStroke(pattern, 0, GuitarPatterns.Up)
        expect(pattern.strings[0].getValue()).toBe(0b111100)
        GuitarPatterns.load(pattern, GuitarPatterns.DefaultPattern)
        GuitarPatterns.setLength(pattern, 6)
        expect([pattern.length.getValue(), pattern.library.getValue()]).toEqual([6, -1])
    })
    it("starts a new Guitar with the seeded library patterns", () => {
        const {boxGraph, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
            ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        boxGraph.beginTransaction()
        const unit = () => AudioUnitBox.create(boxGraph, UUID.generate(), box => {
            box.collection.refer(rootBox.audioUnits)
            box.output.refer(primaryAudioBusBox.input)
        })
        const created = InstrumentFactories.Guitar.create(boxGraph, unit().input, "Guitar", InstrumentFactories.Guitar.defaultIcon)
        const host = unit().input
        const reference = PluginDevices.createInstrument(boxGraph, "GuitarDeviceBox", UUID.generate(), box => box.host.refer(host))
        GuitarPatterns.SeedNames.forEach((name, index) => GuitarPatterns.load(GuitarPatterns.slot(numberOf(reference), index),
            GuitarPatterns.Library.findIndex(pattern => pattern.name === name)))
        boxGraph.endTransaction()
        Array.from({length: GuitarPatterns.SlotCount}, (_, index) => expect(GuitarPatterns.snapshot(GuitarPatterns.slot(numberOf(created), index)))
            .toEqual(GuitarPatterns.snapshot(GuitarPatterns.slot(numberOf(reference), index))))
    })
    it("packs a bend per string", () => {
        const packed = GuitarPatterns.withBend(GuitarPatterns.withBend(0, 0, 4), 4, 2)
        expect(Array.from({length: 6}, (_, string) => GuitarPatterns.bendOf(packed, string))).toEqual([4, 0, 0, 0, 2, 0])
        expect(GuitarPatterns.bendOf(GuitarPatterns.withBend(packed, 0, 0), 0)).toBe(0)
        expect(GuitarPatterns.withBend(0, 5, 99)).toBe(4 << 15)
        expect(GuitarPatterns.bendOf(7 << 6, 2)).toBe(4)
    })
    it("has unique names", () => {
        const names = GuitarPatterns.Library.map(({name}) => name)
        expect(new Set(names).size).toBe(names.length)
    })
    it("uses only known letters and fits the step count", () => {
        GuitarPatterns.Library.forEach(({name, text}) => {
            expect(GuitarPatterns.tokens(text).join(""), name).toBe(text)
            GuitarPatterns.tokens(text).forEach(token => expect(token, name).toMatch(/^([DUduMmpXcBAS1-6.\-]|\([1-6]{2,6}\))$/))
            expect(GuitarPatterns.parse(text).length, name).toBeLessThanOrEqual(GuitarPatterns.StepCount)
        })
    })
    it("picks grouped strings together in one step", () => {
        const steps = GuitarPatterns.parse("(61).3")
        expect(steps.length).toBe(3)
        expect(steps[0]).toMatchObject({kind: GuitarPatterns.Pick, strings: 0b100001})
        expect(steps[2]).toMatchObject({kind: GuitarPatterns.Pick, strings: 0b001000})
    })
    it("plays the low strings for m and p", () => {
        const [chug, power] = GuitarPatterns.parse("mp")
        expect(chug).toMatchObject({kind: GuitarPatterns.Mute, strings: 0b000111})
        expect(power).toMatchObject({kind: GuitarPatterns.Down, strings: 0b000111})
    })
})
