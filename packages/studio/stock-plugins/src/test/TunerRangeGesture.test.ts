import {describe, expect, it} from "vitest"
import {BoxEditing, DeviceFields, BooleanField, Float32Field} from "@opendaw/lib-box"
import {UUID} from "@opendaw/lib-std"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton, PluginDevices} from "@opendaw/studio-adapters"
import {TunerCanvasLayout} from "../../../../../crates/stock-devices/device-tuner/editor/TunerCanvasLayout"
import {TunerRangeGesture} from "../../../../../crates/stock-devices/device-tuner/editor/TunerRangeGesture"
import {TunerViewState} from "../../../../../crates/stock-devices/device-tuner/editor/TunerViewState"

describe("tuner range gesture", () => {
    it.each([[0, 240], [480, 0], [0, 0]])("does not preview or commit a canvas sized %s by %s", (width, height) => {
        const state = new TunerViewState(69, 6)
        const commits: Array<number> = []
        const gesture = new TunerRangeGesture(state, width, height, range => commits.push(range.center))
        for (const displacement of [0, 10, -10]) {
            gesture.move(displacement, displacement)
            expect(state.preview).toBeUndefined()
        }
        gesture.approve()
        expect([state.center, state.span]).toEqual([69, 6])
        expect(commits).toEqual([])
    })
    it("ignores a click with a tiny pointer jitter", () => {
        const state = new TunerViewState(69, 6)
        const commits: Array<number> = []
        const gesture = new TunerRangeGesture(state, 480, 240, range => commits.push(range.center))
        gesture.move(1, -2)
        expect(state.preview).toBeUndefined()
        gesture.approve()
        expect(commits).toEqual([])
    })
    it("previews all movements and commits pan, zoom and Manual in a single undo step", () => {
        const {boxGraph, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
            ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        boxGraph.beginTransaction()
        const unit = AudioUnitBox.create(boxGraph, UUID.generate(), box => {
            box.collection.refer(rootBox.audioUnits)
            box.output.refer(primaryAudioBusBox.input)
        })
        const box = PluginDevices.createEffect(boxGraph, "TunerDeviceBox", UUID.generate(), box => box.host.refer(unit.audioEffects))
        boxGraph.endTransaction()
        const editing = new BoxEditing(boxGraph)
        const state = new TunerViewState(69, 6)
        const gesture = new TunerRangeGesture(state, 480, 240, range => editing.modify(() => {
            DeviceFields.typed(box, "historyCenter", Float32Field).setValue(range.center)
            DeviceFields.typed(box, "historySpan", Float32Field).setValue(range.span)
            DeviceFields.typed(box, "autoFollow", BooleanField).setValue(false)
        }))
        for (const displacement of [10, 20, 30, 40]) {gesture.move(-displacement, displacement)}
        state.update(0, true, 440, true, {center: 69, span: 6})
        expect(state.center).toBeGreaterThan(69)
        expect(state.span).toBeLessThan(6)
        expect(DeviceFields.typed(box, "historyCenter", Float32Field).getValue()).toBe(69)
        expect(editing.canUndo()).toBe(false)
        gesture.approve()
        expect(DeviceFields.typed(box, "historyCenter", Float32Field).getValue()).toBeCloseTo(state.center)
        expect(DeviceFields.typed(box, "historySpan", Float32Field).getValue()).toBeCloseTo(state.span)
        expect(DeviceFields.typed(box, "autoFollow", BooleanField).getValue()).toBe(false)
        expect(editing.undo()).toBe(true)
        expect(editing.canUndo()).toBe(false)
        expect([DeviceFields.typed(box, "historyCenter", Float32Field).getValue(), DeviceFields.typed(box, "historySpan", Float32Field).getValue(), DeviceFields.typed(box, "autoFollow", BooleanField).getValue()]).toEqual([69, 6, true])
        expect(editing.redo()).toBe(true)
        expect(DeviceFields.typed(box, "historyCenter", Float32Field).getValue()).toBeCloseTo(state.center)
    })
    it("cancels preview without committing and clamps extreme pan/zoom", () => {
        const state = new TunerViewState(69, 6)
        const commits: Array<number> = []
        const gesture = new TunerRangeGesture(state, 480, 240, range => commits.push(range.center))
        gesture.move(10000, -10000)
        expect(state.preview).toEqual({center: 12, span: TunerCanvasLayout.fit(480, 240).maxSpan})
        gesture.cancel()
        expect(state.preview).toBeUndefined()
        expect([state.center, state.span]).toEqual([69, 6])
        expect(commits).toEqual([])
    })
})
