import {describe, expect, it} from "vitest"
import {asInstanceOf, Option, UUID} from "@opendaw/lib-std"
import {
    Address, applyUpdateTasks, BoxEditing, BoxGraph, DeviceSchemaBox, Int32Field, PointerField, PrimitiveType, SchemaBox,
    SchemaRegistry, StringField
} from "@opendaw/lib-box"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {PluginCatalogue, PluginDevices, ProjectSkeleton} from "@opendaw/studio-adapters"
import {FrameTasks} from "@opendaw/plugin-frame"
import {PluginFrameEdits} from "./PluginFrameEdits"

const setup = () => {
    const {boxGraph, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    boxGraph.beginTransaction()
    const unit = AudioUnitBox.create(boxGraph, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
    })
    const other = AudioUnitBox.create(boxGraph, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
    })
    const device = PluginDevices.createEffect(boxGraph, "EuclidDeviceBox", UUID.generate(), box => box.host.refer(unit.midiEffects))
    boxGraph.endTransaction()
    const scope: PluginFrameEdits.Scope = {
        box: device, ownTypes: ["EuclidLaneBox"], members: () => new Set([device]), samples: [], offers: () => false
    }
    return {boxGraph, device, unit, other, scope, editing: new BoxEditing(boxGraph)}
}

const fieldKey = (box: DeviceSchemaBox | SchemaBox, name: string): number => box.field(name).unwrap(name).fieldKey

// a lane as a frame would build it in its replica: a new box task with the lane's bytes
const laneTask = (device: DeviceSchemaBox, change: (lane: SchemaBox) => void): FrameTasks[number] => {
    const scratch = new BoxGraph(Option.None)
    scratch.beginTransaction()
    const uuid = UUID.generate()
    const lane = asInstanceOf(SchemaRegistry.create(scratch, "EuclidLaneBox", uuid).unwrap("lane"), SchemaBox)
    change(lane)
    scratch.endTransaction()
    return {type: "new", name: "EuclidLaneBox", uuid, buffer: lane.toArrayBuffer()}
}

const run = (graph: BoxGraph, editing: BoxEditing, scope: PluginFrameEdits.Scope, tasks: unknown): boolean => {
    if (!PluginFrameEdits.validate(scope, graph, tasks)) {return false}
    return editing.modify(() => {
        applyUpdateTasks(graph, tasks)
        PluginFrameEdits.audit(scope, graph, tasks)
        return true
    }).unwrapOrElse(false)
}

const runs = (graph: BoxGraph, editing: BoxEditing, scope: PluginFrameEdits.Scope, tasks: unknown): boolean => {
    try {
        return run(graph, editing, scope, tasks)
    } catch {
        return false
    }
}

describe("PluginFrameEdits", () => {
    it("accepts a value in range on the device", () => {
        const {boxGraph, device, scope, editing} = setup()
        const address = Address.compose(device.address.uuid, fieldKey(device, "length")).decompose()
        expect(runs(boxGraph, editing, scope, [{type: "update-primitive", address, primitiveType: PrimitiveType.Int32, value: 16}]))
            .toBe(true)
        expect(asInstanceOf(device.field("length").unwrap(), Int32Field).getValue()).toBe(16)
    })
    it("refuses a value outside the field's constraints", () => {
        const {boxGraph, device, scope} = setup()
        const address = Address.compose(device.address.uuid, fieldKey(device, "length")).decompose()
        expect(PluginFrameEdits.validate(scope, boxGraph,
            [{type: "update-primitive", address, primitiveType: PrimitiveType.Int32, value: 1000}])).toBe(false)
        expect(PluginFrameEdits.validate(scope, boxGraph,
            [{type: "update-primitive", address, primitiveType: PrimitiveType.Int32, value: 1.5}])).toBe(false)
    })
    it("refuses the device's place in the project", () => {
        const {boxGraph, device, other, scope} = setup()
        const index = Address.compose(device.address.uuid, fieldKey(device, "index")).decompose()
        expect(PluginFrameEdits.validate(scope, boxGraph,
            [{type: "update-primitive", address: index, primitiveType: PrimitiveType.Int32, value: 3}])).toBe(false)
        const enabled = Address.compose(device.address.uuid, fieldKey(device, "enabled")).decompose()
        expect(PluginFrameEdits.validate(scope, boxGraph,
            [{type: "update-primitive", address: enabled, primitiveType: PrimitiveType.Boolean, value: false}])).toBe(false)
        const host = Address.compose(device.address.uuid, fieldKey(device, "host")).decompose()
        expect(PluginFrameEdits.validate(scope, boxGraph,
            [{type: "update-pointer", address: host, target: other.midiEffects.address.decompose()}])).toBe(false)
        const label = Address.compose(device.address.uuid, fieldKey(device, "label")).decompose()
        expect(PluginFrameEdits.validate(scope, boxGraph,
            [{type: "update-primitive", address: label, primitiveType: PrimitiveType.String, value: "Lead"}])).toBe(true)
    })
    it("refuses tasks of a malformed shape", () => {
        const {boxGraph, scope} = setup()
        expect(PluginFrameEdits.validate(scope, boxGraph, [{type: "delete", uuid: new Uint8Array(3)}])).toBe(false)
        expect(PluginFrameEdits.validate(scope, boxGraph, [{type: "update-pointer", address: "x"}])).toBe(false)
        expect(PluginFrameEdits.validate(scope, boxGraph, [{type: "update-bytes"}])).toBe(false)
        expect(PluginFrameEdits.validate(scope, boxGraph, {length: 1})).toBe(false)
        expect(PluginFrameEdits.validate(scope, boxGraph, [null])).toBe(false)
    })
    it("accepts a new lane pointing into its device", () => {
        const {boxGraph, device, scope, editing} = setup()
        const task = laneTask(device, lane => {
            asInstanceOf(lane.field("device").unwrap(), PointerField).targetAddress = Option.wrap(device.field("lanes").unwrap().address)
            asInstanceOf(lane.field("note").unwrap(), Int32Field).setValue(64)
        })
        expect(runs(boxGraph, editing, scope, [task])).toBe(true)
        expect(boxGraph.findBox(task.type === "new" ? task.uuid : UUID.Lowest).nonEmpty()).toBe(true)
    })
    it("rolls back a new lane pointing at another unit", () => {
        const {boxGraph, device, other, scope, editing} = setup()
        const task = laneTask(device, lane =>
            asInstanceOf(lane.field("device").unwrap(), PointerField).targetAddress = Option.wrap(other.midiEffects.address))
        expect(runs(boxGraph, editing, scope, [task])).toBe(false)
        expect(boxGraph.findBox(task.type === "new" ? task.uuid : UUID.Lowest).isEmpty()).toBe(true)
    })
    it("rolls back a new lane holding a value out of range", () => {
        const {boxGraph, device, scope, editing} = setup()
        const lanes = device.field("lanes").unwrap().address
        const task = laneTask(device, lane => {
            asInstanceOf(lane.field("device").unwrap(), PointerField).targetAddress = Option.wrap(lanes)
            asInstanceOf(lane.field("note").unwrap(), Int32Field).replayValue(500)
        })
        expect(runs(boxGraph, editing, scope, [task])).toBe(false)
        expect(boxGraph.findBox(task.type === "new" ? task.uuid : UUID.Lowest).isEmpty()).toBe(true)
    })
    it("finds every stock plugin's new boxes in range", () => {
        const failures = PluginCatalogue.stock.flatMap(({boxType, boxes}) => [boxType, ...(boxes ?? []).map(({class: {name}}) => name)])
            .filter(name => SchemaRegistry.find(name).nonEmpty())
            .flatMap(name => {
                const scratch = new BoxGraph(Option.None)
                scratch.beginTransaction()
                const box = SchemaRegistry.create(scratch, name, UUID.generate()).unwrap(name)
                scratch.endTransaction()
                return PluginFrameEdits.outOfRange(box).map(field => `${field.toString()} = ${String(field.getValue())}`)
            })
        expect(failures).toEqual([])
    })
    it("refuses an edit writing more strings than its budget", () => {
        const {boxGraph, device, scope} = setup()
        const address = Address.compose(device.address.uuid, fieldKey(device, "label")).decompose()
        const labels = (count: number, length: number) => Array.from({length: count}, () =>
            ({type: "update-primitive", address, primitiveType: PrimitiveType.String, value: "x".repeat(length)}))
        const perTask = PluginFrameEdits.MAX_STRING
        const fitting = PluginFrameEdits.MAX_PAYLOAD / perTask
        expect(PluginFrameEdits.validate(scope, boxGraph, labels(fitting, perTask))).toBe(true)
        expect(PluginFrameEdits.validate(scope, boxGraph, labels(fitting + 1, perTask))).toBe(false)
        expect(PluginFrameEdits.validate(scope, boxGraph, labels(1, perTask + 1))).toBe(false)
    })
    it("keeps the budget when the edit runs", () => {
        const {boxGraph, device, scope, editing} = setup()
        const address = Address.compose(device.address.uuid, fieldKey(device, "label")).decompose()
        const task = {type: "update-primitive", address, primitiveType: PrimitiveType.String, value: "x".repeat(1024)}
        expect(runs(boxGraph, editing, scope, [task, task])).toBe(true)
        expect(asInstanceOf(device.field("label").unwrap(), StringField).getValue()).toBe("x".repeat(1024))
    })
    it("only accepts positions the transport can be at", () => {
        expect(PluginFrameEdits.isPosition(0)).toBe(true)
        expect(PluginFrameEdits.isPosition(960)).toBe(true)
        expect(PluginFrameEdits.isPosition(-1)).toBe(false)
        expect(PluginFrameEdits.isPosition(Number.NaN)).toBe(false)
        expect(PluginFrameEdits.isPosition("0")).toBe(false)
    })
})
