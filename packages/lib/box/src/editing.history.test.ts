import {beforeEach, describe, expect, it} from "vitest"
import {BooleanField, BoxGraph} from "./"
import {Box, BoxConstruct} from "./box"
import {NoPointers, VertexVisitor} from "./vertex"
import {UnreferenceableType} from "./pointer"
import {Maybe, Option, panic, Procedure, safeExecute, UUID} from "@opendaw/lib-std"
import {BoxEditing} from "./editing"

type FlagBoxFields = { 1: BooleanField }

class FlagBox extends Box<UnreferenceableType, FlagBoxFields> {
    static create(graph: BoxGraph, uuid: UUID.Bytes, constructor?: Procedure<FlagBox>): FlagBox {
        return graph.stageBox(new FlagBox({uuid, graph, name: "FlagBox", pointerRules: NoPointers}), constructor)
    }

    private constructor(construct: BoxConstruct<UnreferenceableType>) {super(construct)}

    protected initializeFields(): FlagBoxFields {
        return {1: BooleanField.create({parent: this, fieldKey: 1, fieldName: "flag", deprecated: false, pointerRules: NoPointers}, false)}
    }

    accept<R>(visitor: VertexVisitor<R>): Maybe<R> {return safeExecute(undefined, this)}

    get tags(): Readonly<Record<string, string | number | boolean>> {return {}}
    get flag(): BooleanField {return this.getField(1)}
}

describe("editing history", () => {
    interface Scene {
        graph: BoxGraph
        editing: BoxEditing
    }

    beforeEach<Scene>((scene: Scene) => {
        scene.graph = new BoxGraph(Option.wrap((name: keyof any, graph: BoxGraph, uuid: UUID.Bytes, constructor: Procedure<Box>) =>
            name === "FlagBox" ? FlagBox.create(graph, uuid, constructor as Procedure<FlagBox>) : panic()))
        scene.editing = new BoxEditing(scene.graph)
    })

    const create = ({graph, editing}: Scene, mark: boolean = true): FlagBox =>
        editing.modify(() => FlagBox.create(graph, UUID.generate()), mark).unwrap()

    it("follows undo and redo with the same objects", (scene: Scene) => {
        const {editing} = scene
        expect(editing.history).toEqual([])
        create(scene)
        create(scene)
        const complete = editing.history.flat()
        expect(editing.history.length).toBe(2)
        editing.undo()
        expect(editing.history.flat()).toHaveLength(1)
        expect(editing.history[0][0]).toBe(complete[0])
        editing.redo()
        expect(editing.history.flat().every((modification, index) => modification === complete[index])).true
    })

    it("tells a new step from a redone one", (scene: Scene) => {
        const {editing} = scene
        create(scene)
        const [[undone]] = editing.history
        editing.undo()
        create(scene)
        expect(editing.history.length).toBe(1)
        expect(editing.history[0][0]).not.toBe(undone)
    })

    it("shows the open step, which keeps its objects when it is marked", (scene: Scene) => {
        const {editing} = scene
        const box = create(scene)
        editing.modify(() => box.flag.setValue(true), false)
        expect(editing.history.length).toBe(2)
        const open = editing.history[1][0]
        expect(open.updates.map(({type}) => type)).toEqual(["primitive"])
        editing.mark()
        expect(editing.history.length).toBe(2)
        expect(editing.history[1][0]).toBe(open)
        editing.undo()
        expect(editing.history.length).toBe(1)
    })

    it("is not empty exactly when there is something to undo", (scene: Scene) => {
        const {editing} = scene
        const agrees = () => expect(editing.history.length > 0).toBe(editing.canUndo())
        agrees()
        create(scene, false)
        agrees()
        editing.undo()
        agrees()
        editing.redo()
        agrees()
        editing.clear()
        agrees()
    })

    it("a rolled back checkpoint leaves no trace, a committed one is one step", (scene: Scene) => {
        const {editing} = scene
        create(scene)
        const cancelled = editing.checkpoint()
        create(scene)
        cancelled.rollback()
        expect(editing.history.length).toBe(1)
        const kept = editing.checkpoint()
        create(scene)
        create(scene)
        kept.commit()
        expect(editing.history.map(step => step.length)).toEqual([1, 2])
    })

    it("a reverted draft leaves what was pending before it", (scene: Scene) => {
        const {editing} = scene
        const device = create(scene, false)
        const draft = editing.draft()
        draft.modify(() => device.flag.setValue(true), false)
        draft.revertPending()
        expect(device.isAttached()).toBe(true)
        expect(device.flag.getValue()).toBe(false)
        editing.mark()
        expect(editing.history.length).toBe(1)
        editing.undo()
        expect(device.isAttached()).toBe(false)
    })

    it("a reverted draft leaves what others edited meanwhile", (scene: Scene) => {
        const {graph, editing} = scene
        const device = create(scene)
        const draft = editing.draft()
        draft.modify(() => device.flag.setValue(true), false)
        const recorded = create(scene, false)
        draft.modify(() => {FlagBox.create(graph, UUID.generate())}, false)
        expect(graph.boxes().length).toBe(3)
        draft.revertPending()
        expect(device.flag.getValue()).toBe(false)
        expect(recorded.isAttached()).toBe(true)
        expect(graph.boxes().length).toBe(2)
        draft.revertPending()
        expect(graph.boxes().length).toBe(2)
    })

    it("a draft reverts nothing that is marked, by itself or by others", (scene: Scene) => {
        const {editing} = scene
        const device = create(scene)
        const draft = editing.draft()
        draft.modify(() => device.flag.setValue(true), false)
        editing.mark()
        draft.revertPending()
        expect(device.flag.getValue()).toBe(true)
        draft.modify(() => device.flag.setValue(false))
        draft.revertPending()
        expect(device.flag.getValue()).toBe(false)
        expect(editing.history.length).toBe(3)
    })

    it("a reverted draft leaves no undo step", (scene: Scene) => {
        const {editing} = scene
        const device = create(scene)
        const draft = editing.draft()
        draft.modify(() => device.flag.setValue(true), false)
        draft.revertPending()
        expect(editing.history.length).toBe(1)
    })

    it("cannot be changed from outside", (scene: Scene) => {
        const {editing} = scene
        create(scene)
        const steps = editing.history
        create(scene)
        expect(steps.length).toBe(1)
    })
})
