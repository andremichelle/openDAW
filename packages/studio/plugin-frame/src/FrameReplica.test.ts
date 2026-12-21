// The replica of a plugin's boxes in a frame: an edit is recorded and sent, the studio's changes are applied and not
// sent back, a failing change of the studio leaves no transaction open, an edit made inside a studio change runs once
// the change is applied and is recorded like any other edit.
import {describe, expect, it} from "vitest"
import {asInstanceOf, Exec, UUID} from "@opendaw/lib-std"
import {BoxSchema, Float32Field, PointerTypes, SchemaBox, SchemaRegistry} from "@opendaw/lib-box"
import {FrameReplica, Recording} from "./FrameReplica"
import {FrameTasks} from "./FrameProtocol"

const Name = "FrameReplicaTestBox"

const schema: BoxSchema<PointerTypes> = {
    type: "box", class: {
        name: Name, fields: {
            1: {type: "float32", name: "gain", constraints: "any", unit: ""},
            2: {type: "float32", name: "echo", constraints: "any", unit: ""}
        }
    }
}

const fieldOf = (replica: FrameReplica, uuid: UUID.Bytes, name: string): Float32Field =>
    asInstanceOf(asInstanceOf(replica.graph.findBox(uuid).unwrap("box"), SchemaBox).field(name).unwrap(name), Float32Field)

const recordOf = (replica: FrameReplica, procedure: Exec): Recording => {
    const recorded: Array<Recording> = []
    replica.record(procedure, recording => recorded.push(recording))
    expect(recorded).toHaveLength(1)
    return recorded[0]
}

// a studio replica holding one box, and the tasks that create it
const setup = (): { readonly uuid: UUID.Bytes, readonly tasks: FrameTasks } => {
    const source = new FrameReplica([schema])
    const uuid = UUID.generate()
    const {tasks} = recordOf(source, () => {
        SchemaRegistry.create(source.graph, Name, uuid).unwrap("box")
    })
    return {uuid, tasks}
}

describe("FrameReplica", () => {
    it("records an edit as tasks another replica applies", () => {
        const {uuid, tasks} = setup()
        const replica = new FrameReplica([schema])
        replica.apply(tasks)
        const {tasks: edit} = recordOf(replica, () => fieldOf(replica, uuid, "gain").setValue(0.5))
        expect(edit).toHaveLength(1)
        expect(edit[0].type).toBe("update-primitive")
        const other = new FrameReplica([schema])
        other.apply(tasks)
        other.apply(edit)
        expect(fieldOf(other, uuid, "gain").getValue()).toBe(0.5)
    })

    it("joins an edit inside an edit", () => {
        const {uuid, tasks} = setup()
        const replica = new FrameReplica([schema])
        replica.apply(tasks)
        const inner: Array<Recording> = []
        const {tasks: edit} = recordOf(replica, () => {
            fieldOf(replica, uuid, "gain").setValue(0.25)
            replica.record(() => fieldOf(replica, uuid, "echo").setValue(0.75), recording => inner.push(recording))
        })
        expect(inner).toHaveLength(0)
        expect(edit).toHaveLength(2)
    })

    it("rolls back a failing change of the studio and stays usable", () => {
        const {uuid, tasks} = setup()
        const replica = new FrameReplica([schema])
        replica.apply(tasks)
        const gain = fieldOf(replica, uuid, "gain")
        const valid: FrameTasks = [{type: "update-primitive", address: gain.address.decompose(), primitiveType: gain.type, value: 0.5}]
        const broken: FrameTasks = [...valid, {type: "delete", uuid: UUID.generate()}]
        expect(() => replica.apply(broken)).toThrow()
        expect(replica.graph.inTransaction()).toBe(false)
        expect(gain.getValue()).toBe(0.0)
        replica.apply(valid)
        expect(gain.getValue()).toBe(0.5)
        expect(recordOf(replica, () => gain.setValue(0.25)).tasks).toHaveLength(1)
    })

    it("rolls back a failing edit and leaves no recording behind", () => {
        const {uuid, tasks} = setup()
        const replica = new FrameReplica([schema])
        replica.apply(tasks)
        const gain = fieldOf(replica, uuid, "gain")
        expect(() => replica.record(() => {
            gain.setValue(0.5)
            throw new Error("edit failed")
        }, () => expect.unreachable())).toThrow("edit failed")
        expect(replica.graph.inTransaction()).toBe(false)
        expect(gain.getValue()).toBe(0.0)
        replica.notePosition("gain", 1)
        expect(recordOf(replica, () => gain.setValue(0.25)).positions.size).toBe(0)
    })

    it("runs an edit made inside a change of the studio once the change is applied and records it", () => {
        const {uuid, tasks} = setup()
        const replica = new FrameReplica([schema])
        replica.apply(tasks)
        const gain = fieldOf(replica, uuid, "gain")
        const echo = fieldOf(replica, uuid, "echo")
        const recorded: Array<Recording> = []
        const subscription = gain.subscribe(() => {
            expect(replica.isApplying()).toBe(true)
            replica.record(() => echo.setValue(gain.getValue()), recording => recorded.push(recording))
            expect(echo.getValue()).toBe(0.0)
        })
        replica.apply([{type: "update-primitive", address: gain.address.decompose(), primitiveType: gain.type, value: 0.5}])
        subscription.terminate()
        expect(echo.getValue()).toBe(0.5)
        expect(recorded).toHaveLength(1)
        expect(recorded[0].tasks).toHaveLength(1)
        const [task] = recorded[0].tasks
        expect(task.type === "update-primitive" && task.value).toBe(0.5)
    })

    it("drops the edits waiting for a change of the studio that fails", () => {
        const {uuid, tasks} = setup()
        const replica = new FrameReplica([schema])
        replica.apply(tasks)
        const gain = fieldOf(replica, uuid, "gain")
        const recorded: Array<Recording> = []
        replica.graph.subscribeToAllUpdatesImmediate({
            onUpdate: () => {if (replica.isApplying()) {replica.defer(() => recorded.push({tasks: [], positions: new Map()}))}}
        })
        expect(() => replica.apply([
            {type: "update-primitive", address: gain.address.decompose(), primitiveType: gain.type, value: 0.5},
            {type: "delete", uuid: UUID.generate()}
        ])).toThrow()
        replica.apply([])
        expect(recorded).toHaveLength(0)
    })
})
