// Selecting, editing and undoing must leave every pattern as the history says, nothing may be written outside of it.
import {describe, expect, it} from "vitest"
import {asDefined, Exec, UUID, ValueMapping} from "@opendaw/lib-std"
import {BoxEditing, Float32Field, Int32Field, InstrumentDeviceSchemaBox, PointerTypes, PrimitiveField} from "@opendaw/lib-box"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {InstrumentFactories, PluginBoxes, ProjectSkeleton, SchemaParameters} from "@opendaw/studio-adapters"
import {Surgeon} from "../../../../../crates/stock-devices/device-surgeon/editor/Surgeon"
import {SurgeonModel} from "../../../../../crates/stock-devices/device-surgeon/editor/SurgeonModel"
import {SurgeonPatterns} from "../../../../../crates/stock-devices/device-surgeon/editor/SurgeonPatterns"

const numberAt = (box: InstrumentDeviceSchemaBox, path: string): PrimitiveField<number, PointerTypes> => {
    const field = PluginBoxes.fieldAt(box, path)
    return field instanceof Int32Field || field instanceof Float32Field ? field : expect.unreachable(path)
}

const setup = () => {
    const {boxGraph, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    const editing = new BoxEditing(boxGraph)
    const box = editing.modify(() => {
        const unit = AudioUnitBox.create(boxGraph, UUID.generate(), unitBox => {
            unitBox.collection.refer(rootBox.audioUnits)
            unitBox.output.refer(primaryAudioBusBox.input)
        })
        return InstrumentFactories.Surgeon.create(boxGraph, unit.input, "Surgeon", InstrumentFactories.Surgeon.defaultIcon)
    }, false).unwrap()
    editing.mark()
    const descriptions = SchemaParameters.describe(box)
    const live = ({field}: Surgeon.Spec) => numberAt(box, `live.${field}`)
    const mapping = (spec: Surgeon.Spec): ValueMapping<number> => {
        const description = asDefined(descriptions.find(entry => entry.field === live(spec)), spec.field)
        return description.type === "number" ? description.valueMapping : expect.unreachable(spec.field)
    }
    const slot = numberAt(box, "slot")
    const selected = numberAt(box, "pattern")
    const patterns = new SurgeonPatterns(live, mapping, (pattern, {field}) => numberAt(box, `patterns.${pattern}.${field}`), selected, target => slot.setValue(target))
    // box units rounded: defaults are doubles until a first write stores them as 32 bit floats
    const values = (model: SurgeonModel.Pattern) => JSON.stringify(Surgeon.valuesOf(model, mapping).map(([{key}, value]) => [key, Number(value.toFixed(5))]))
    // as a pattern's 32 bit fields hold the values
    const stored = (model: SurgeonModel.Pattern) =>
        JSON.stringify(Surgeon.valuesOf(model, mapping).map(([{key}, value]) => [key, Math.fround(value)]))
    const snapshot = () => Array.from({length: Surgeon.PatternCount}, (_, index) => values(patterns.patternModel(index)))
    const step = (procedure: Exec) => {
        editing.modify(procedure)
        editing.mark()
    }
    const seed = numberAt(box, "live.seed")
    return {editing, patterns, slot, selected, seed, snapshot, step, stored, values}
}

describe("Surgeon patterns and the history", () => {
    it("undoing a pattern switch leaves every pattern untouched", () => {
        const {editing, patterns, slot, selected, snapshot, step} = setup()
        const before = snapshot()
        expect(new Set(before).size).toBe(8)
        step(() => patterns.select(1))
        expect(snapshot()).toEqual(before)
        editing.undo()
        expect(selected.getValue()).toBe(0)
        expect(slot.getValue()).toBe(0)
        expect(snapshot()).toEqual(before)
        editing.redo()
        expect(selected.getValue()).toBe(1)
        expect(snapshot()).toEqual(before)
    })
    it("an edit goes to the selected pattern only, and undo takes it back", () => {
        const {editing, patterns, seed, snapshot, step} = setup()
        step(() => patterns.select(2))
        const before = snapshot()
        step(() => seed.setValue(4711))
        const edited = snapshot()
        expect(patterns.patternModel(2).pitch.seed).toBe(4711)
        expect(edited.filter((pattern, index) => pattern !== before[index]).length).toBe(1)
        editing.undo()
        expect(snapshot()).toEqual(before)
        editing.redo()
        expect(snapshot()).toEqual(edited)
    })
    it("an edit survives switching away and back, through undo and redo", () => {
        const {editing, patterns, seed, snapshot, step, values} = setup()
        step(() => seed.setValue(4711))
        const edited = snapshot()
        step(() => patterns.select(5))
        expect(snapshot()).toEqual(edited)
        expect(values(patterns.liveModel())).toBe(values(patterns.patternModel(5)))
        step(() => patterns.select(0))
        expect(patterns.liveModel().pitch.seed).toBe(4711)
        editing.undo()
        editing.undo()
        expect(snapshot()).toEqual(edited)
        expect(patterns.liveModel().pitch.seed).toBe(4711)
        editing.redo()
        editing.redo()
        expect(snapshot()).toEqual(edited)
    })
    it("selecting the selected pattern or Off keeps the live values", () => {
        const {patterns, slot, selected, seed, snapshot, step} = setup()
        step(() => seed.setValue(4711))
        const edited = snapshot()
        step(() => patterns.select(Surgeon.Off))
        expect(slot.getValue()).toBe(Surgeon.Off)
        expect(selected.getValue()).toBe(0)
        step(() => patterns.select(0))
        expect(patterns.liveModel().pitch.seed).toBe(4711)
        expect(snapshot()).toEqual(edited)
    })
    it("pasting into another pattern leaves the selected one alone", () => {
        const {editing, patterns, snapshot, step, values} = setup()
        const before = snapshot()
        step(() => patterns.writePattern(4, patterns.patternModel(0)))
        expect(values(patterns.patternModel(4))).toBe(before[0])
        editing.undo()
        expect(snapshot()).toEqual(before)
    })
    it("starts with the rolled patterns the studio started a Surgeon with", () => {
        const {patterns, stored} = setup()
        const first = patterns.patternModel(0)
        Array.from({length: 7}, (_, index) => index + 1).forEach(index =>
            expect(stored(patterns.patternModel(index))).toBe(stored(SurgeonModel.rollAll(first, index))))
    })
})
