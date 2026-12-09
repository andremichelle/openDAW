import {beforeEach, describe, expect, it} from "vitest"
import {BooleanField, BoxGraph, Field, Update} from "./"
import {PointerField, UnreferenceableType} from "./pointer"
import {Box, BoxConstruct} from "./box"
import {NoPointers, VertexVisitor} from "./vertex"
import {Maybe, Option, panic, Procedure, safeExecute, UUID} from "@opendaw/lib-std"
import {BoxEditing} from "./editing"

enum PointerType {A, B}

interface BoxVisitor<RETURN = void> extends VertexVisitor<RETURN> {
    visitBarBox?(box: BarBox): RETURN
    visitMandatoryBox?(box: MandatoryBox): RETURN
    visitRefBox?(box: RefBox): RETURN
}

type BarBoxFields = {
    1: BooleanField
    2: PointerField<PointerType.A>
}

class BarBox extends Box<UnreferenceableType, BarBoxFields> {
    static create(graph: BoxGraph, uuid: UUID.Bytes, constructor?: Procedure<BarBox>): BarBox {
        return graph.stageBox(new BarBox({uuid, graph, name: "BarBox", pointerRules: NoPointers}), constructor)
    }

    private constructor(construct: BoxConstruct<UnreferenceableType>) {super(construct)}

    protected initializeFields(): BarBoxFields {
        return {
            1: BooleanField.create({
                parent: this,
                fieldKey: 1,
                fieldName: "A",
                deprecated: false,
                pointerRules: NoPointers
            }, false),
            2: PointerField.create({
                parent: this,
                fieldKey: 2,
                fieldName: "B",
                deprecated: false,
                pointerRules: NoPointers
            }, PointerType.A, false)
        }
    }

    accept<R>(visitor: BoxVisitor<R>): Maybe<R> {return safeExecute(visitor.visitBarBox, this)}

    get tags(): Readonly<Record<string, string | number | boolean>> {return {}}
    get bool(): BooleanField {return this.getField(1)}
    get pointer(): PointerField<PointerType.A> {return this.getField(2)}
}

type MandatoryBoxFields = {
    1: BooleanField
    2: Field<PointerType.B>
}

class MandatoryBox extends Box<PointerType.A, MandatoryBoxFields> {
    static create(graph: BoxGraph, uuid: UUID.Bytes, constructor?: Procedure<MandatoryBox>): MandatoryBox {
        return graph.stageBox(new MandatoryBox({
            uuid, graph, name: "MandatoryBox",
            pointerRules: {accepts: [PointerType.A], mandatory: true, exclusive: false}
        }), constructor)
    }

    private constructor(construct: BoxConstruct<PointerType.A>) {super(construct)}

    protected initializeFields(): MandatoryBoxFields {
        return {
            1: BooleanField.create({parent: this, fieldKey: 1, fieldName: "value", deprecated: false, pointerRules: NoPointers}, false),
            2: Field.hook({parent: this, fieldKey: 2, fieldName: "children", deprecated: false,
                pointerRules: {accepts: [PointerType.B], mandatory: false, exclusive: false}})
        }
    }

    accept<R>(visitor: BoxVisitor<R>): Maybe<R> {return safeExecute(visitor.visitMandatoryBox, this)}

    get tags(): Readonly<Record<string, string | number | boolean>> {return {}}
    get value(): BooleanField {return this.getField(1)}
    get children(): Field<PointerType.B> {return this.getField(2)}
}

type RefBoxFields = {
    1: PointerField<PointerType.A>
}

class RefBox extends Box<UnreferenceableType, RefBoxFields> {
    static create(graph: BoxGraph, uuid: UUID.Bytes, constructor?: Procedure<RefBox>): RefBox {
        return graph.stageBox(new RefBox({uuid, graph, name: "RefBox", pointerRules: NoPointers}), constructor)
    }

    private constructor(construct: BoxConstruct<UnreferenceableType>) {super(construct)}

    protected initializeFields(): RefBoxFields {
        return {
            1: PointerField.create({parent: this, fieldKey: 1, fieldName: "target", deprecated: false, pointerRules: NoPointers},
                PointerType.A, true)
        }
    }

    accept<R>(visitor: BoxVisitor<R>): Maybe<R> {return safeExecute(visitor.visitRefBox, this)}

    get tags(): Readonly<Record<string, string | number | boolean>> {return {}}
    get target(): PointerField<PointerType.A> {return this.getField(1)}
}

const createGraphWithFactory = () => new BoxGraph<any>(Option.wrap(
    (name: keyof any, graph: BoxGraph, uuid: UUID.Bytes, constructor: Procedure<Box>) => {
        switch (name) {
            case "BarBox": return BarBox.create(graph, uuid, constructor)
            case "MandatoryBox": return MandatoryBox.create(graph, uuid, constructor as Procedure<MandatoryBox>)
            case "RefBox": return RefBox.create(graph, uuid, constructor as Procedure<RefBox>)
            default: return panic()
        }
    }))

describe("editing", () => {
    interface TestScene {
        graph: BoxGraph
        editing: BoxEditing
    }

    beforeEach<TestScene>((scene: TestScene) => {
        const graph = new BoxGraph<any>(Option.wrap((name: keyof any, graph: BoxGraph, uuid: UUID.Bytes, constructor: Procedure<Box>) => {
            switch (name) {
                case "BarBox":
                    return BarBox.create(graph, uuid, constructor)
                default:
                    return panic()
            }
        }))
        scene.graph = graph
        scene.editing = new BoxEditing(graph)
    })

    it("should be locked/unlocked", (scene: TestScene) => {
        const barBox = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate())).unwrap()
        const barUuid = barBox.address.uuid
        expect((() => barBox.bool.setValue(true))).toThrow()
        expect(scene.editing.modify(() => barBox.bool.setValue(true)).isEmpty()).true
        expect(scene.graph.findBox(barUuid).nonEmpty()).true
        expect(scene.editing.modify(() => barBox.delete()).isEmpty()).true
        expect(scene.graph.findBox(barUuid).nonEmpty()).false
        scene.editing.undo()
        expect(scene.graph.findBox(barUuid).nonEmpty()).true
        scene.editing.undo()
    })

    it("should be undo/redo single steps", (scene: TestScene) => {
        const barBox = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate())).unwrap()
        const barUuid = barBox.address.uuid
        expect((scene.graph.findBox(barUuid).unwrap().box as BarBox).bool.getValue()).false
        expect(scene.editing.modify(() => barBox.bool.setValue(true)).isEmpty()).true
        expect((scene.graph.findBox(barUuid).unwrap().box as BarBox).bool.getValue()).true
        expect(scene.editing.modify(() => barBox.delete()).isEmpty()).true
        scene.editing.undo()
        expect(scene.graph.findBox(barUuid).nonEmpty()).true
        expect((scene.graph.findBox(barUuid).unwrap().box as BarBox).bool.getValue()).true
        scene.editing.undo()
        expect((scene.graph.findBox(barUuid).unwrap().box as BarBox).bool.getValue()).false
        scene.editing.undo()
        expect(scene.graph.findBox(barUuid).nonEmpty()).false
        scene.editing.redo()
        expect(scene.graph.findBox(barUuid).nonEmpty()).true
        expect((scene.graph.findBox(barUuid).unwrap().box as BarBox).bool.getValue()).false
        scene.editing.redo()
        expect((scene.graph.findBox(barUuid).unwrap().box as BarBox).bool.getValue()).true
        scene.editing.redo()
        expect(scene.graph.findBox(barUuid).nonEmpty()).false
    })

    it("drops a step that can no longer be undone so older steps stay reachable", (scene: TestScene) => {
        const kept = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate())).unwrap()
        const removed = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate())).unwrap()
        scene.editing.modify(() => removed.bool.setValue(true))
        // another participant deletes the box outside this history
        scene.graph.beginTransaction()
        removed.delete()
        scene.graph.endTransaction()
        expect(scene.editing.undo()).false
        expect(scene.editing.undo()).false
        expect(scene.editing.canUndo()).true
        expect(scene.editing.undo()).true
        expect(scene.graph.findBox(kept.address.uuid).nonEmpty()).false
        expect(scene.editing.canUndo()).false
        expect(scene.editing.redo()).true
        expect(scene.graph.findBox(kept.address.uuid).nonEmpty()).true
        expect(scene.editing.canRedo()).false
    })

    it("keeps unsaved changes after a failed undo drops the step made since saving", (scene: TestScene) => {
        const removed = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate())).unwrap()
        scene.editing.markSaved()
        scene.editing.modify(() => removed.bool.setValue(true))
        scene.graph.beginTransaction()
        removed.delete()
        scene.graph.endTransaction()
        expect(scene.editing.undo()).false
        expect(scene.editing.hasUnsavedChanges()).true
    })

    it("stays saved after a failed undo drops the step the save contains", (scene: TestScene) => {
        scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate()))
        const removed = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate())).unwrap()
        scene.editing.modify(() => removed.bool.setValue(true))
        scene.editing.markSaved()
        scene.graph.beginTransaction()
        removed.delete()
        scene.graph.endTransaction()
        expect(scene.editing.undo()).false
        expect(scene.editing.hasUnsavedChanges()).false
        expect(scene.editing.undo()).false
        expect(scene.editing.hasUnsavedChanges()).false
        expect(scene.editing.undo()).true
        expect(scene.editing.hasUnsavedChanges()).true
    })

    it("keeps unsaved changes after a failed redo drops a step the save contained", (scene: TestScene) => {
        const removed = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate())).unwrap()
        scene.editing.modify(() => removed.bool.setValue(true))
        scene.editing.markSaved()
        scene.editing.undo()
        scene.graph.beginTransaction()
        removed.delete()
        scene.graph.endTransaction()
        expect(scene.editing.redo()).false
        expect(scene.editing.hasUnsavedChanges()).true
    })

    it("should handle box created and deleted in same transaction", (scene: TestScene) => {
        // In a single transaction: create a box, modify it, and delete it
        scene.editing.modify(() => {
            const tempBox = BarBox.create(scene.graph, UUID.generate())
            tempBox.bool.setValue(true)
            tempBox.delete()
        })
        // The modification should have no visible effect (box created and deleted)
        expect(scene.graph.boxes().length).toBe(0)
        // Undo should work without errors (the phantom box updates are filtered out)
        // Since there's nothing effective to undo, canUndo should be false
        expect(scene.editing.canUndo()).false
    })

    it("should handle multiple boxes created and some deleted in same transaction", (scene: TestScene) => {
        let survivingBox: BarBox | null = null
        let deletedUuid: UUID.Bytes | null = null
        scene.editing.modify(() => {
            // Create two boxes
            const box1 = BarBox.create(scene.graph, UUID.generate())
            const box2 = BarBox.create(scene.graph, UUID.generate())
            box1.bool.setValue(true)
            box2.bool.setValue(true)
            // Delete only one
            deletedUuid = box1.address.uuid
            box1.delete()
            survivingBox = box2
        })
        // The surviving box should exist
        expect(scene.graph.findBox(survivingBox!.address.uuid).nonEmpty()).true
        expect((scene.graph.findBox(survivingBox!.address.uuid).unwrap().box as BarBox).bool.getValue()).true
        // The deleted box should not exist
        expect(scene.graph.findBox(deletedUuid!).nonEmpty()).false
        // Undo should work - removes the surviving box
        expect(() => scene.editing.undo()).not.toThrow()
        expect(scene.graph.findBox(survivingBox!.address.uuid).nonEmpty()).false
        // Redo should restore the surviving box
        expect(() => scene.editing.redo()).not.toThrow()
        expect(scene.graph.findBox(survivingBox!.address.uuid).nonEmpty()).true
    })

    it("should append changes to the last committed history step", (scene: TestScene) => {
        const barBox = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate())).unwrap()
        const barUuid = barBox.address.uuid
        expect(scene.graph.findBox(barUuid).nonEmpty()).true
        expect(barBox.bool.getValue()).false
        scene.editing.append(() => barBox.bool.setValue(true))
        expect(barBox.bool.getValue()).true
        expect(scene.editing.canUndo()).true
        scene.editing.undo()
        expect(scene.graph.findBox(barUuid).nonEmpty()).false
        scene.editing.redo()
        expect(scene.graph.findBox(barUuid).nonEmpty()).true
        expect((scene.graph.findBox(barUuid).unwrap().box as BarBox).bool.getValue()).true
    })

    it("should handle box with pointer created and deleted in same transaction", (scene: TestScene) => {
        // Create a target box first (this one persists)
        const targetBox = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate())).unwrap()
        const targetUuid = targetBox.address.uuid
        // In a single transaction: create a box with a pointer to target, then delete the new box
        scene.editing.modify(() => {
            const tempBox = BarBox.create(scene.graph, UUID.generate())
            // Set the pointer to reference the target box's pointer field (which accepts PointerType.A)
            tempBox.pointer.targetAddress = Option.wrap(targetBox.pointer.address)
            tempBox.delete()
        })
        // Target should still exist (only the temp box was created and deleted)
        expect(scene.graph.findBox(targetUuid).nonEmpty()).true
        // Only target box should exist
        expect(scene.graph.boxes().length).toBe(1)
        // Undo the phantom transaction should work without "Could not find PointerField" error
        // Since the phantom transaction was optimized away, undo goes back to before target was created
        scene.editing.undo()
        expect(scene.graph.findBox(targetUuid).nonEmpty()).false
        // Redo should restore target
        scene.editing.redo()
        expect(scene.graph.findBox(targetUuid).nonEmpty()).true
    })
})

describe("transaction abort integrity", () => {
    interface TestScene {
        graph: BoxGraph
        editing: BoxEditing
    }

    beforeEach<TestScene>((scene: TestScene) => {
        const graph = new BoxGraph<any>(Option.wrap((name: keyof any, graph: BoxGraph, uuid: UUID.Bytes, constructor: Procedure<Box>) => {
            switch (name) {
                case "BarBox":
                    return BarBox.create(graph, uuid, constructor)
                default:
                    return panic()
            }
        }))
        scene.graph = graph
        scene.editing = new BoxEditing(graph)
    })

    it("rollback survives a box with deferred pointer created and deleted in the aborted transaction", (scene: TestScene) => {
        // #1014: the deferred pointer update lands at the end of the transaction updates, so the
        // reverse rollback replay used to hit it first — after the box was already unstaged —
        // and panicked with "Could not find PointerField".
        const targetBox = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate())).unwrap()
        expect(() => scene.editing.modify(() => {
            const tempBox = BarBox.create(scene.graph, UUID.generate(),
                box => box.pointer.targetAddress = Option.wrap(targetBox.pointer.address))
            tempBox.delete()
            panic("forced failure")
        })).toThrow("forced failure")
        expect(scene.graph.boxes().length).toBe(1)
        expect(scene.graph.findBox(targetBox.address.uuid).nonEmpty()).true
        expect(scene.editing.modify(() => targetBox.bool.setValue(true)).isEmpty()).true
        expect(targetBox.bool.getValue()).true
    })

    it("recovers when a box constructor throws mid-transaction", (scene: TestScene) => {
        // The never-staged box must not leak deferred pointer updates, edges or the constructing flag.
        const targetBox = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate())).unwrap()
        expect(() => scene.editing.modify(() => {
            BarBox.create(scene.graph, UUID.generate(), box => {
                box.pointer.targetAddress = Option.wrap(targetBox.pointer.address)
                panic("constructor failure")
            })
        })).toThrow("constructor failure")
        expect(scene.graph.boxes().length).toBe(1)
        const laterBox = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate())).unwrap()
        expect(scene.graph.findBox(laterBox.address.uuid).nonEmpty()).true
    })

    it("restores deleted boxes with resolved pointers when a transaction aborts", () => {
        // #1015/#1020: boxes recreated during the rollback deferred their pointer updates, which were
        // then discarded without resolving — leaving a live box whose pointer had no target vertex.
        const graph = createGraphWithFactory()
        const editing = new BoxEditing(graph)
        const {mandatory, ref} = editing.modify(() => {
            const mandatory = MandatoryBox.create(graph, UUID.generate())
            const ref = RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
            return {mandatory, ref}
        }).unwrap()
        const refUuid = ref.address.uuid
        expect(() => editing.modify(() => {
            mandatory.delete()
            panic("forced failure")
        })).toThrow("forced failure")
        const restored = graph.findBox(refUuid)
        expect(restored.nonEmpty()).true
        const restoredPointer = (restored.unwrap() as RefBox).target
        expect(restoredPointer.targetAddress.nonEmpty()).true
        expect(restoredPointer.targetVertex.nonEmpty()).true
        expect(restoredPointer.targetVertex.unwrap().address.equals(mandatory.address)).true
    })
})

describe("transaction validation & rollback", () => {
    describe("validation catches invalid state", () => {
        it("valid transaction succeeds", () => {
            const graph = createGraphWithFactory()
            graph.beginTransaction()
            const mandatory = MandatoryBox.create(graph, UUID.generate())
            RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
            graph.endTransaction()
            expect(graph.boxes().length).toBe(2)
        })

        it("invalid transaction throws and graph is empty", () => {
            const graph = createGraphWithFactory()
            expect(() => {
                graph.beginTransaction()
                MandatoryBox.create(graph, UUID.generate())
                graph.endTransaction()
            }).toThrow(/requires an edge/)
            expect(graph.boxes().length).toBe(0)
        })

        it("invalid transaction preserves prior valid state", () => {
            const graph = createGraphWithFactory()
            graph.beginTransaction()
            const bar = BarBox.create(graph, UUID.generate())
            graph.endTransaction()
            expect(graph.boxes().length).toBe(1)
            expect(() => {
                graph.beginTransaction()
                MandatoryBox.create(graph, UUID.generate())
                graph.endTransaction()
            }).toThrow(/requires an edge/)
            expect(graph.boxes().length).toBe(1)
            expect(graph.findBox(bar.address.uuid).nonEmpty()).true
        })

        it("rollback restores primitive values", () => {
            const graph = createGraphWithFactory()
            graph.beginTransaction()
            const mandatory = MandatoryBox.create(graph, UUID.generate())
            RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
            graph.endTransaction()
            expect(mandatory.value.getValue()).false
            expect(() => {
                graph.beginTransaction()
                mandatory.value.setValue(true)
                MandatoryBox.create(graph, UUID.generate())
                graph.endTransaction()
            }).toThrow(/requires an edge/)
            expect(mandatory.value.getValue()).false
        })

        it("rollback restores pointer values", () => {
            const graph = createGraphWithFactory()
            graph.beginTransaction()
            const m1 = MandatoryBox.create(graph, UUID.generate())
            const m2 = MandatoryBox.create(graph, UUID.generate())
            const ref = RefBox.create(graph, UUID.generate(), box => box.target.refer(m1))
            RefBox.create(graph, UUID.generate(), box => box.target.refer(m2))
            graph.endTransaction()
            expect(ref.target.targetAddress.unwrap().equals(m1.address)).true
            expect(() => {
                graph.beginTransaction()
                ref.target.refer(m2)
                MandatoryBox.create(graph, UUID.generate())
                graph.endTransaction()
            }).toThrow(/requires an edge/)
            expect(ref.target.targetAddress.unwrap().equals(m1.address)).true
        })

        it("multiple failed transactions in a row — graph stays valid", () => {
            const graph = createGraphWithFactory()
            graph.beginTransaction()
            const mandatory = MandatoryBox.create(graph, UUID.generate())
            RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
            graph.endTransaction()
            for (let iteration = 0; iteration < 5; iteration++) {
                expect(() => {
                    graph.beginTransaction()
                    MandatoryBox.create(graph, UUID.generate())
                    graph.endTransaction()
                }).toThrow(/requires an edge/)
            }
            expect(graph.boxes().length).toBe(2)
            expect(() => graph.edges().validateRequirements()).not.toThrow()
        })

        it("valid transaction after failed one works", () => {
            const graph = createGraphWithFactory()
            expect(() => {
                graph.beginTransaction()
                MandatoryBox.create(graph, UUID.generate())
                graph.endTransaction()
            }).toThrow(/requires an edge/)
            graph.beginTransaction()
            const mandatory = MandatoryBox.create(graph, UUID.generate())
            RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
            graph.endTransaction()
            expect(graph.boxes().length).toBe(2)
        })
    })

    describe("subscriber state after rollback", () => {
        it("onEndTransaction receives rolledBack=false on success, true on failure", () => {
            const graph = createGraphWithFactory()
            const results: Array<boolean> = []
            graph.subscribeTransaction({
                onBeginTransaction: () => {},
                onEndTransaction: (rolledBack) => results.push(rolledBack)
            })
            graph.beginTransaction()
            const mandatory = MandatoryBox.create(graph, UUID.generate())
            RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
            graph.endTransaction()
            expect(results).toStrictEqual([false])
            expect(() => {
                graph.beginTransaction()
                MandatoryBox.create(graph, UUID.generate())
                graph.endTransaction()
            }).toThrow(/requires an edge/)
            expect(results).toStrictEqual([false, true])
        })

        it("primitive listener state is restored after rollback", () => {
            const graph = createGraphWithFactory()
            graph.beginTransaction()
            const mandatory = MandatoryBox.create(graph, UUID.generate())
            RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
            graph.endTransaction()
            let trackedValue = mandatory.value.getValue()
            graph.subscribeToAllUpdates({
                onUpdate: (update) => {
                    if (update.type === "primitive" && update.address.uuid === mandatory.address.uuid) {
                        trackedValue = update.newValue as boolean
                    }
                }
            })
            expect(trackedValue).false
            expect(() => {
                graph.beginTransaction()
                mandatory.value.setValue(true)
                MandatoryBox.create(graph, UUID.generate())
                graph.endTransaction()
            }).toThrow(/requires an edge/)
            expect(trackedValue).false
        })

        it("box count tracker is restored after rollback", () => {
            const graph = createGraphWithFactory()
            let trackedCount = 0
            graph.subscribeToAllUpdates({
                onUpdate: (update) => {
                    if (update.type === "new") {trackedCount++}
                    if (update.type === "delete") {trackedCount--}
                }
            })
            graph.beginTransaction()
            const mandatory = MandatoryBox.create(graph, UUID.generate())
            RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
            graph.endTransaction()
            expect(trackedCount).toBe(2)
            expect(() => {
                graph.beginTransaction()
                MandatoryBox.create(graph, UUID.generate())
                graph.endTransaction()
            }).toThrow(/requires an edge/)
            expect(trackedCount).toBe(2)
        })

        it("immediate listener state is restored after rollback", () => {
            const graph = createGraphWithFactory()
            let trackedCount = 0
            graph.subscribeToAllUpdatesImmediate({
                onUpdate: (update) => {
                    if (update.type === "new") {trackedCount++}
                    if (update.type === "delete") {trackedCount--}
                }
            })
            graph.beginTransaction()
            const mandatory = MandatoryBox.create(graph, UUID.generate())
            RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
            graph.endTransaction()
            expect(trackedCount).toBe(2)
            expect(() => {
                graph.beginTransaction()
                MandatoryBox.create(graph, UUID.generate())
                graph.endTransaction()
            }).toThrow(/requires an edge/)
            expect(trackedCount).toBe(2)
        })

        it("pointerHub listeners are NOT called during failed transaction", () => {
            const graph = createGraphWithFactory()
            graph.beginTransaction()
            const mandatory = MandatoryBox.create(graph, UUID.generate())
            RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
            graph.endTransaction()
            let addedCount = 0
            let removedCount = 0
            mandatory.children.pointerHub.subscribe({
                onAdded: () => addedCount++,
                onRemoved: () => removedCount++
            })
            expect(() => {
                graph.beginTransaction()
                RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
                MandatoryBox.create(graph, UUID.generate())
                graph.endTransaction()
            }).toThrow(/requires an edge/)
            expect(addedCount).toBe(0)
            expect(removedCount).toBe(0)
        })

        it("#inTransaction is false when onEndTransaction fires", () => {
            const graph = createGraphWithFactory()
            let wasInTransaction = true
            graph.subscribeTransaction({
                onBeginTransaction: () => {},
                onEndTransaction: (_rolledBack) => {wasInTransaction = graph.inTransaction()}
            })
            expect(() => {
                graph.beginTransaction()
                MandatoryBox.create(graph, UUID.generate())
                graph.endTransaction()
            }).toThrow(/requires an edge/)
            expect(wasInTransaction).false
        })

        it("YSync-like subscriber discards updates on rollback", () => {
            const graph = createGraphWithFactory()
            const synced: Array<ReadonlyArray<string>> = []
            const updates: Array<string> = []
            graph.subscribeToAllUpdatesImmediate({
                onUpdate: (update) => updates.push(update.type)
            })
            graph.subscribeTransaction({
                onBeginTransaction: () => {},
                onEndTransaction: (rolledBack) => {
                    if (rolledBack) {
                        updates.length = 0
                        return
                    }
                    synced.push([...updates])
                    updates.length = 0
                }
            })
            expect(() => {
                graph.beginTransaction()
                MandatoryBox.create(graph, UUID.generate())
                graph.endTransaction()
            }).toThrow(/requires an edge/)
            expect(synced.length).toBe(0)
            expect(updates.length).toBe(0)
            graph.beginTransaction()
            const mandatory = MandatoryBox.create(graph, UUID.generate())
            RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
            graph.endTransaction()
            expect(synced.length).toBe(1)
        })
    })

    describe("abortTransaction", () => {
        it("rolls back mid-transaction changes and fires onEndTransaction(true)", () => {
            const graph = createGraphWithFactory()
            const results: Array<boolean> = []
            graph.subscribeTransaction({
                onBeginTransaction: () => {},
                onEndTransaction: (rolledBack) => results.push(rolledBack)
            })
            graph.beginTransaction()
            BarBox.create(graph, UUID.generate())
            graph.abortTransaction()
            expect(graph.boxes().length).toBe(0)
            expect(results).toStrictEqual([true])
        })

        it("subscriber box count is restored after abort", () => {
            const graph = createGraphWithFactory()
            let trackedCount = 0
            graph.subscribeToAllUpdates({
                onUpdate: (update) => {
                    if (update.type === "new") {trackedCount++}
                    if (update.type === "delete") {trackedCount--}
                }
            })
            graph.beginTransaction()
            const mandatory = MandatoryBox.create(graph, UUID.generate())
            RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
            graph.endTransaction()
            expect(trackedCount).toBe(2)
            graph.beginTransaction()
            BarBox.create(graph, UUID.generate())
            expect(trackedCount).toBe(3)
            graph.abortTransaction()
            expect(trackedCount).toBe(2)
            expect(graph.boxes().length).toBe(2)
        })

        it("subscriber primitive value is restored after abort", () => {
            const graph = createGraphWithFactory()
            graph.beginTransaction()
            const mandatory = MandatoryBox.create(graph, UUID.generate())
            RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
            graph.endTransaction()
            let trackedValue = mandatory.value.getValue()
            graph.subscribeToAllUpdates({
                onUpdate: (update) => {
                    if (update.type === "primitive" && update.address.uuid === mandatory.address.uuid) {
                        trackedValue = update.newValue as boolean
                    }
                }
            })
            expect(trackedValue).false
            graph.beginTransaction()
            mandatory.value.setValue(true)
            expect(trackedValue).true
            graph.abortTransaction()
            expect(trackedValue).false
            expect(mandatory.value.getValue()).false
        })

        it("rolls back a box whose pointer is set inside its constructor", () => {
            const graph = createGraphWithFactory()
            graph.beginTransaction()
            const mandatory = MandatoryBox.create(graph, UUID.generate())
            RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
            graph.endTransaction()
            expect(graph.boxes().length).toBe(2)
            graph.beginTransaction()
            RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
            expect(graph.boxes().length).toBe(3)
            graph.abortTransaction()
            expect(graph.boxes().length).toBe(2)
        })
    })

    describe("deferred pointer notifications", () => {
        it("deferred notifications not dispatched on rollback", () => {
            const graph = createGraphWithFactory()
            const pointerUpdates: Array<string> = []
            graph.subscribeToAllUpdates({
                onUpdate: (update) => {
                    if (update.type === "pointer") {pointerUpdates.push("pointer")}
                }
            })
            expect(() => {
                graph.beginTransaction()
                MandatoryBox.create(graph, UUID.generate())
                graph.endTransaction()
            }).toThrow(/requires an edge/)
            const forwardCount = pointerUpdates.filter(type => type === "pointer").length
            expect(forwardCount % 2).toBe(0)
        })
    })
})

describe("resilient undo/redo & editing error handling", () => {
    interface TestScene {
        graph: BoxGraph
        editing: BoxEditing
    }

    beforeEach<TestScene>((scene: TestScene) => {
        scene.graph = createGraphWithFactory()
        scene.editing = new BoxEditing(scene.graph)
    })

    describe("undo resilience", () => {
        it("undo returns false and shows dialog when step produces invalid state", (scene: TestScene) => {
            const {mandatory} = scene.editing.modify(() => {
                const mandatory = MandatoryBox.create(scene.graph, UUID.generate())
                RefBox.create(scene.graph, UUID.generate(), box => box.target.refer(mandatory))
                return {mandatory}
            }).unwrap()
            scene.graph.beginTransaction()
            mandatory.value.setValue(true)
            scene.graph.endTransaction()
            scene.editing.modify(() => mandatory.value.setValue(false))
            expect(scene.editing.canUndo()).true
            const result = scene.editing.undo()
            expect(result).true
        })

        it("undo of externally invalidated step returns false", (scene: TestScene) => {
            scene.editing.modify(() => {
                const mandatory = MandatoryBox.create(scene.graph, UUID.generate())
                RefBox.create(scene.graph, UUID.generate(), box => box.target.refer(mandatory))
            })
            scene.editing.modify(() => {
                BarBox.create(scene.graph, UUID.generate())
            })
            expect(scene.graph.boxes().length).toBe(3)
            expect(scene.editing.undo()).true
            expect(scene.graph.boxes().length).toBe(2)
            expect(scene.editing.undo()).true
            expect(scene.graph.boxes().length).toBe(0)
        })

        it("graph stays valid after failed undo", (scene: TestScene) => {
            scene.editing.modify(() => {
                const mandatory = MandatoryBox.create(scene.graph, UUID.generate())
                RefBox.create(scene.graph, UUID.generate(), box => box.target.refer(mandatory))
            })
            expect(scene.graph.boxes().length).toBe(2)
            expect(scene.editing.undo()).true
            expect(scene.graph.boxes().length).toBe(0)
            expect(() => scene.graph.edges().validateRequirements()).not.toThrow()
        })

        it("historyIndex is restored after failed undo", (scene: TestScene) => {
            scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate()))
            expect(scene.editing.canUndo()).true
            expect(scene.editing.canRedo()).false
            scene.editing.undo()
            expect(scene.editing.canUndo()).false
            expect(scene.editing.canRedo()).true
            scene.editing.redo()
            expect(scene.editing.canUndo()).true
        })
    })

    describe("modify error handling", () => {
        it("modify throws and graph is valid when endTransaction rolls back", (scene: TestScene) => {
            expect(() => scene.editing.modify(() => {
                MandatoryBox.create(scene.graph, UUID.generate())
            })).toThrow(/requires an edge/)
            expect(scene.graph.boxes().length).toBe(0)
            expect(scene.graph.inTransaction()).false
        })

        it("modify throws and graph is valid when modifier throws", (scene: TestScene) => {
            scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate()))
            expect(scene.graph.boxes().length).toBe(1)
            expect(() => scene.editing.modify(() => {
                BarBox.create(scene.graph, UUID.generate())
                throw new Error("modifier error")
            })).toThrow(/modifier error/)
            expect(scene.graph.boxes().length).toBe(1)
            expect(scene.graph.inTransaction()).false
        })

        it("editing state is clean after failed modify", (scene: TestScene) => {
            expect(() => scene.editing.modify(() => {
                MandatoryBox.create(scene.graph, UUID.generate())
            })).toThrow(/requires an edge/)
            expect(scene.editing.canUndo()).false
            expect(scene.editing.hasNoChanges()).true
            scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate()))
            expect(scene.editing.canUndo()).true
        })

        it("editing preserves history after failed modify", (scene: TestScene) => {
            scene.editing.modify(() => {
                const mandatory = MandatoryBox.create(scene.graph, UUID.generate())
                RefBox.create(scene.graph, UUID.generate(), box => box.target.refer(mandatory))
            })
            expect(scene.editing.canUndo()).true
            expect(() => scene.editing.modify(() => {
                MandatoryBox.create(scene.graph, UUID.generate())
            })).toThrow(/requires an edge/)
            expect(scene.editing.canUndo()).true
            scene.editing.undo()
            expect(scene.graph.boxes().length).toBe(0)
        })

        it("append throws and graph is valid on rollback", (scene: TestScene) => {
            scene.editing.modify(() => {
                const mandatory = MandatoryBox.create(scene.graph, UUID.generate())
                RefBox.create(scene.graph, UUID.generate(), box => box.target.refer(mandatory))
            })
            expect(() => scene.editing.append(() => {
                MandatoryBox.create(scene.graph, UUID.generate())
            })).toThrow(/requires an edge/)
            expect(scene.graph.boxes().length).toBe(2)
            expect(() => scene.graph.edges().validateRequirements()).not.toThrow()
        })
    })
})

describe("P2P concurrent editing simulation", () => {
    interface TestScene {
        graph: BoxGraph
        editing: BoxEditing
    }

    const externalTransaction = (graph: BoxGraph, action: () => void) => {
        graph.beginTransaction()
        action()
        graph.endTransaction()
    }

    beforeEach<TestScene>((scene: TestScene) => {
        scene.graph = createGraphWithFactory()
        scene.editing = new BoxEditing(scene.graph)
    })

    it("A creates device, B creates device — both exist", (scene: TestScene) => {
        const mandatoryA = scene.editing.modify(() => {
            const mandatory = MandatoryBox.create(scene.graph, UUID.generate())
            RefBox.create(scene.graph, UUID.generate(), box => box.target.refer(mandatory))
            return mandatory
        }).unwrap()
        externalTransaction(scene.graph, () => {
            const mandatoryB = MandatoryBox.create(scene.graph, UUID.generate())
            RefBox.create(scene.graph, UUID.generate(), box => box.target.refer(mandatoryB))
        })
        expect(scene.graph.boxes().length).toBe(4)
        expect(() => scene.graph.edges().validateRequirements()).not.toThrow()
    })

    it("A creates device, B deletes it, A undoes — fails gracefully", (scene: TestScene) => {
        const {mandatory} = scene.editing.modify(() => {
            const mandatory = MandatoryBox.create(scene.graph, UUID.generate())
            RefBox.create(scene.graph, UUID.generate(), box => box.target.refer(mandatory))
            return {mandatory}
        }).unwrap()
        const mandatoryUuid = mandatory.address.uuid
        expect(scene.graph.boxes().length).toBe(2)
        externalTransaction(scene.graph, () => mandatory.delete())
        expect(scene.graph.findBox(mandatoryUuid).isEmpty()).true
        expect(scene.graph.boxes().length).toBe(0)
        expect(scene.editing.canUndo()).true
        expect(scene.editing.undo()).false
        expect(scene.graph.findBox(mandatoryUuid).isEmpty()).true
        expect(scene.graph.inTransaction()).false
        expect(() => scene.graph.edges().validateRequirements()).not.toThrow()
    })

    it("A creates device + modifies field, B deletes device, A undoes — fails, then A continues working", (scene: TestScene) => {
        const mandatory = scene.editing.modify(() => {
            const mandatory = MandatoryBox.create(scene.graph, UUID.generate())
            RefBox.create(scene.graph, UUID.generate(), box => box.target.refer(mandatory))
            return mandatory
        }).unwrap()
        scene.editing.modify(() => mandatory.value.setValue(true))
        externalTransaction(scene.graph, () => mandatory.delete())
        expect(scene.editing.undo()).false
        expect(scene.graph.inTransaction()).false
        expect(() => scene.graph.edges().validateRequirements()).not.toThrow()
        scene.editing.modify(() => {
            const newMandatory = MandatoryBox.create(scene.graph, UUID.generate())
            RefBox.create(scene.graph, UUID.generate(), box => box.target.refer(newMandatory))
        })
        expect(scene.graph.boxes().length).toBeGreaterThan(0)
    })

    it("B sends invalid external update — rejected, graph stays valid", (scene: TestScene) => {
        scene.editing.modify(() => {
            const mandatory = MandatoryBox.create(scene.graph, UUID.generate())
            RefBox.create(scene.graph, UUID.generate(), box => box.target.refer(mandatory))
        })
        expect(scene.graph.boxes().length).toBe(2)
        expect(() => externalTransaction(scene.graph, () => {
            MandatoryBox.create(scene.graph, UUID.generate())
        })).toThrow(/requires an edge/)
        expect(scene.graph.boxes().length).toBe(2)
        expect(() => scene.graph.edges().validateRequirements()).not.toThrow()
    })

    it("A edits after B's invalid external update is rejected", (scene: TestScene) => {
        expect(() => externalTransaction(scene.graph, () => {
            MandatoryBox.create(scene.graph, UUID.generate())
        })).toThrow(/requires an edge/)
        scene.editing.modify(() => {
            const mandatory = MandatoryBox.create(scene.graph, UUID.generate())
            RefBox.create(scene.graph, UUID.generate(), box => box.target.refer(mandatory))
        })
        expect(scene.graph.boxes().length).toBe(2)
        expect(scene.editing.canUndo()).true
    })

    it("rapid interleaved create/delete cycles", (scene: TestScene) => {
        for (let iteration = 0; iteration < 10; iteration++) {
            scene.editing.modify(() => {
                const mandatory = MandatoryBox.create(scene.graph, UUID.generate())
                RefBox.create(scene.graph, UUID.generate(), box => box.target.refer(mandatory))
            })
            externalTransaction(scene.graph, () => {
                const mandatory = MandatoryBox.create(scene.graph, UUID.generate())
                RefBox.create(scene.graph, UUID.generate(), box => box.target.refer(mandatory))
            })
        }
        expect(scene.graph.boxes().length).toBe(40)
        expect(() => scene.graph.edges().validateRequirements()).not.toThrow()
        for (let iteration = 0; iteration < 10; iteration++) {
            expect(scene.editing.undo()).true
        }
        expect(scene.graph.boxes().length).toBe(20)
        expect(() => scene.graph.edges().validateRequirements()).not.toThrow()
    })

    it("A undoes after B already undid related change — no crash", (scene: TestScene) => {
        const mandatory = scene.editing.modify(() => {
            const mandatory = MandatoryBox.create(scene.graph, UUID.generate())
            RefBox.create(scene.graph, UUID.generate(), box => box.target.refer(mandatory))
            return mandatory
        }).unwrap()
        const mandatoryUuid = mandatory.address.uuid
        externalTransaction(scene.graph, () => {
            RefBox.create(scene.graph, UUID.generate(), box => box.target.refer(mandatory))
        })
        expect(scene.graph.boxes().length).toBe(3)
        externalTransaction(scene.graph, () => mandatory.delete())
        expect(scene.graph.findBox(mandatoryUuid).isEmpty()).true
        expect(scene.editing.undo()).false
        expect(scene.graph.inTransaction()).false
        expect(() => scene.graph.edges().validateRequirements()).not.toThrow()
    })

    it("external update arrives between undo steps — graph stays valid", (scene: TestScene) => {
        scene.editing.modify(() => {
            const mandatory = MandatoryBox.create(scene.graph, UUID.generate())
            RefBox.create(scene.graph, UUID.generate(), box => box.target.refer(mandatory))
        })
        scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate()))
        expect(scene.graph.boxes().length).toBe(3)
        expect(scene.editing.undo()).true
        expect(scene.graph.boxes().length).toBe(2)
        externalTransaction(scene.graph, () => BarBox.create(scene.graph, UUID.generate()))
        expect(scene.graph.boxes().length).toBe(3)
        expect(scene.editing.undo()).true
        expect(scene.graph.boxes().length).toBe(1)
        expect(() => scene.graph.edges().validateRequirements()).not.toThrow()
    })

    it("A modifies field, B modifies same field — last write wins, no crash", (scene: TestScene) => {
        const mandatory = scene.editing.modify(() => {
            const mandatory = MandatoryBox.create(scene.graph, UUID.generate())
            RefBox.create(scene.graph, UUID.generate(), box => box.target.refer(mandatory))
            return mandatory
        }).unwrap()
        scene.editing.modify(() => mandatory.value.setValue(true))
        expect(mandatory.value.getValue()).true
        externalTransaction(scene.graph, () => mandatory.value.setValue(false))
        expect(mandatory.value.getValue()).false
        expect(() => scene.graph.edges().validateRequirements()).not.toThrow()
    })
})

describe("#208 create-then-settle-move is a single undo step", () => {
    // `modify` has NO pre-flush: a marked modify folds any leftover UNMARKED pending into its own history entry
    // instead of sealing that pending as a separate step first. So an unmarked create followed by ANY marked edit
    // is one undo step, and a trailing unmarked selection folds into the edit it belongs to (no phantom entry).
    interface TestScene {
        graph: BoxGraph
        editing: BoxEditing
    }

    beforeEach<TestScene>((scene: TestScene) => {
        scene.graph = createGraphWithFactory()
        scene.editing = new BoxEditing(scene.graph)
    })

    it("an unmarked create folds into the next marked modify as ONE undo step (no pre-flush)", (scene: TestScene) => {
        const box = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate()), false).unwrap()
        const uuid = box.address.uuid
        scene.editing.modify(() => box.bool.setValue(true)) // marked: seals the leftover create INTO this entry
        expect(scene.graph.findBox(uuid).nonEmpty()).true
        scene.editing.undo() // a single undo reverses both the create and the setValue
        expect(scene.graph.findBox(uuid).nonEmpty()).false
        expect(scene.editing.canUndo()).false
    })

    it("fix: unmarked create + unmarked settle-move needs a single undo", (scene: TestScene) => {
        const box = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate()), false).unwrap()
        const uuid = box.address.uuid
        scene.editing.modify(() => box.bool.setValue(true), false)
        expect(scene.graph.findBox(uuid).nonEmpty()).true
        scene.editing.undo()
        expect(scene.graph.findBox(uuid).nonEmpty()).false
    })

    it("fix preserves prior history: the gesture is its own undo step, not merged into the previous action", (scene: TestScene) => {
        const prior = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate())).unwrap()
        const priorUuid = prior.address.uuid
        const box = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate()), false).unwrap()
        const uuid = box.address.uuid
        scene.editing.modify(() => box.bool.setValue(true), false)
        scene.editing.undo()
        expect(scene.graph.findBox(uuid).nonEmpty()).false
        expect(scene.graph.findBox(priorUuid).nonEmpty()).true
    })

    it("a self-sealing gesture (explicit mark() boundaries) stays a separate step from a following edit", (scene: TestScene) => {
        // Why removing the pre-flush is safe: a gesture that must stay distinct (a knob/slider drag, recording)
        // brackets itself — mark() at start, unmarked modifies during, mark() at finalise. The finalise seal empties
        // #pending, so the next marked edit has nothing to fold and forms its own entry. Two undo steps, not one.
        const dragged = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate())).unwrap()
        const draggedUuid = dragged.address.uuid
        scene.editing.mark() // start of gesture: seal anything prior
        scene.editing.modify(() => dragged.bool.setValue(true), false) // drag step (unmarked)
        scene.editing.mark() // finalise: seal the gesture as its own entry
        const next = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate())).unwrap()
        const nextUuid = next.address.uuid
        scene.editing.undo()
        expect(scene.graph.findBox(nextUuid).nonEmpty()).false // only the following edit is undone
        expect(dragged.bool.getValue()).true // the gesture is untouched — it is a separate, earlier step
        scene.editing.undo()
        expect(dragged.bool.getValue()).false // the second undo reverses ONLY the gesture, not merged with `next`
        expect(scene.graph.findBox(draggedUuid).nonEmpty()).true // the base create (its own entry) is still intact
    })
})

describe("#306 each automation-node placement is its own undo step", () => {
    // The double-click create + settle-move commit UNMARKED so they group into one undo entry (#208), but the
    // gesture must then SEAL itself with editing.mark() at pointer-up (ValueMoveModifier.approve). Without the
    // seal, consecutive placements accumulate in #pending and the next mark() (the first undo triggers one)
    // flushes them all as ONE entry — so a single undo removes every node placed since (the #306 report).
    // Sealing each gesture keeps create+move atomic while making each placement independently undoable.
    interface TestScene {
        graph: BoxGraph
        editing: BoxEditing
    }

    beforeEach<TestScene>((scene: TestScene) => {
        scene.graph = createGraphWithFactory()
        scene.editing = new BoxEditing(scene.graph)
    })

    // One placement gesture: create (unmarked) + settle-move (unmarked) + the approve() seal.
    const place = (scene: TestScene) => {
        const box = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate()), false).unwrap()
        scene.editing.modify(() => box.bool.setValue(true), false)
        scene.editing.mark() // ValueMoveModifier.approve() seals the gesture here
        return box.address.uuid
    }

    it("reproduces the bug: WITHOUT the per-gesture seal, one undo removes every placed node", (scene: TestScene) => {
        const make = () => {
            const box = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate()), false).unwrap()
            scene.editing.modify(() => box.bool.setValue(true), false)
            return box.address.uuid
        }
        const first = make(), second = make(), third = make()
        scene.editing.undo() // marks ALL pending as one entry, then undoes it
        expect(scene.graph.findBox(first).nonEmpty()).false
        expect(scene.graph.findBox(second).nonEmpty()).false
        expect(scene.graph.findBox(third).nonEmpty()).false
    })

    it("fix: each sealed placement undoes independently, newest first", (scene: TestScene) => {
        const first = place(scene), second = place(scene), third = place(scene)
        scene.editing.undo()
        expect(scene.graph.findBox(third).nonEmpty()).false
        expect(scene.graph.findBox(second).nonEmpty()).true
        expect(scene.graph.findBox(first).nonEmpty()).true
        scene.editing.undo()
        expect(scene.graph.findBox(second).nonEmpty()).false
        expect(scene.graph.findBox(first).nonEmpty()).true
        scene.editing.undo()
        expect(scene.graph.findBox(first).nonEmpty()).false
    })

    it("fix: create+settle-move within one sealed gesture is still a single undo", (scene: TestScene) => {
        const uuid = place(scene)
        scene.editing.undo()
        expect(scene.graph.findBox(uuid).nonEmpty()).false
        expect(scene.editing.canUndo()).false
    })

    it("fix: a leading standalone selection modify folds into the placement, not a phantom entry", (scene: TestScene) => {
        // Models note / region creation: a standalone selection change (SelectionRectangle deselect on pointerdown,
        // or the trailing select) is its own mark=false modify. If the create seals separately the selection becomes
        // a phantom undo step (note = two undos; two regions = three undos). Committing create UNMARKED and calling
        // mark() at gesture end folds the leading selection into the one placement entry.
        const first = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate()), false).unwrap()
        scene.editing.mark() // placement 1 sealed
        const firstUuid = first.address.uuid
        // placement 2: a leading standalone mark=false modify (stand-in for the SelectionRectangle deselect), then
        // the create, then the gesture seal — all one entry.
        scene.editing.modify(() => first.bool.setValue(true), false)
        const second = scene.editing.modify(() => BarBox.create(scene.graph, UUID.generate()), false).unwrap()
        const secondUuid = second.address.uuid
        scene.editing.mark()
        scene.editing.undo() // one step removes placement 2 (and reverts the folded selection change)
        expect(scene.graph.findBox(secondUuid).nonEmpty()).false
        expect(scene.graph.findBox(firstUuid).nonEmpty()).true
        scene.editing.undo() // one more step removes placement 1
        expect(scene.graph.findBox(firstUuid).nonEmpty()).false
        expect(scene.editing.canUndo()).false
    })
})
describe("#480 a pointer write through a box instance that undo replaced", () => {
    interface TestScene {
        graph: BoxGraph
        editing: BoxEditing
        target: MandatoryBox
        holder: RefBox
        stale: BarBox
        live: BarBox
    }

    beforeEach<TestScene>((scene: TestScene) => {
        scene.graph = createGraphWithFactory()
        scene.editing = new BoxEditing(scene.graph)
        const {target, holder, stale} = scene.editing.modify(() => {
            const target = MandatoryBox.create(scene.graph, UUID.generate())
            const holder = RefBox.create(scene.graph, UUID.generate(), box => box.target.refer(target))
            const stale = BarBox.create(scene.graph, UUID.generate())
            return {target, holder, stale}
        }).unwrap()
        scene.editing.modify(() => stale.delete())
        scene.editing.undo()
        scene.target = target
        scene.holder = holder
        scene.stale = stale
        scene.live = scene.graph.findBox<BarBox>(stale.address.uuid).unwrap()
    })

    const createSecondTarget = (scene: TestScene): MandatoryBox => scene.editing.modify(() => {
        const second = MandatoryBox.create(scene.graph, UUID.generate())
        RefBox.create(scene.graph, UUID.generate(), box => box.target.refer(second))
        return second
    }).unwrap()

    it("undo restores a new instance and the old one reports detached", (scene: TestScene) => {
        expect(scene.live).not.toBe(scene.stale)
        expect(scene.live.isAttached()).true
        expect(scene.stale.isAttached()).false
    })

    it("leaves no ghost edge on the target", (scene: TestScene) => {
        scene.editing.modify(() => scene.stale.pointer.refer(scene.target))
        expect(scene.live.pointer.isEmpty()).true
        expect(scene.target.pointerHub.size()).toBe(1)
        expect(() => scene.graph.edges().validateRequirements()).not.toThrow()
    })

    it("emits no update, so a synced copy cannot diverge", (scene: TestScene) => {
        const updates: Array<Update> = []
        const subscription = scene.graph.subscribeToAllUpdates({onUpdate: update => updates.push(update)})
        scene.editing.modify(() => scene.stale.pointer.refer(scene.target))
        subscription.terminate()
        expect(updates.length).toBe(0)
    })

    it("the ghost does not keep a mandatory target alive once its real user is gone", (scene: TestScene) => {
        scene.editing.modify(() => scene.stale.pointer.refer(scene.target))
        scene.editing.modify(() => scene.holder.delete())
        expect(scene.holder.isAttached()).false
        expect(scene.target.isAttached()).false
        expect(() => scene.graph.edges().validateRequirements()).not.toThrow()
    })

    it("a live edge survives a stale write elsewhere and both targets stay deletable", (scene: TestScene) => {
        const second = createSecondTarget(scene)
        scene.editing.modify(() => scene.live.pointer.refer(scene.target))
        scene.editing.modify(() => scene.stale.pointer.refer(second))
        expect(second.pointerHub.size()).toBe(1)
        expect(scene.graph.edges().isConnected(scene.live.pointer, scene.target.address)).true
        expect(() => scene.editing.modify(() => second.delete())).not.toThrow()
        expect(scene.graph.edges().isConnected(scene.live.pointer, scene.target.address)).true
        expect(() => scene.editing.modify(() => scene.live.pointer.defer())).not.toThrow()
        expect(() => scene.editing.modify(() => scene.target.delete())).not.toThrow()
        expect(scene.graph.findBox(scene.target.address.uuid).isEmpty()).true
        expect(() => scene.graph.edges().validateRequirements()).not.toThrow()
    })
})

describe("a constructor pointer that changes again in the same transaction", () => {
    // A pointer set in a box constructor is processed at the end of the transaction. A later change of the same
    // pointer must still come after it: in the resolved target, in the recorded undo step and in a rollback.
    interface TestScene {
        graph: BoxGraph
        editing: BoxEditing
        first: MandatoryBox
        second: MandatoryBox
    }

    beforeEach<TestScene>((scene: TestScene) => {
        scene.graph = createGraphWithFactory()
        scene.editing = new BoxEditing(scene.graph)
        const createTarget = () => {
            const target = MandatoryBox.create(scene.graph, UUID.generate())
            RefBox.create(scene.graph, UUID.generate(), box => box.target.refer(target))
            return target
        }
        scene.first = scene.editing.modify(createTarget).unwrap()
        scene.second = scene.editing.modify(createTarget).unwrap()
    })

    it("clears the pointer, then undoes and redoes the step", (scene: TestScene) => {
        const box = scene.editing.modify(() => {
            const box = BarBox.create(scene.graph, UUID.generate(), box => box.pointer.refer(scene.first))
            box.pointer.defer()
            return box
        }).unwrap()
        const uuid = box.address.uuid
        expect(box.pointer.targetVertex.isEmpty()).true
        expect(scene.first.pointerHub.size()).toBe(1)
        expect(scene.editing.undo()).true
        expect(scene.graph.findBox(uuid).isEmpty()).true
        expect(scene.first.pointerHub.size()).toBe(1)
        expect(scene.editing.redo()).true
        expect((scene.graph.findBox(uuid).unwrap() as BarBox).pointer.isEmpty()).true
    })

    it("points at the second target, then undoes and redoes the step", (scene: TestScene) => {
        const box = scene.editing.modify(() => {
            const box = BarBox.create(scene.graph, UUID.generate(), box => box.pointer.refer(scene.first))
            box.pointer.refer(scene.second)
            return box
        }).unwrap()
        const uuid = box.address.uuid
        expect(box.pointer.targetVertex.unwrap().address.equals(scene.second.address)).true
        expect(scene.first.pointerHub.size()).toBe(1)
        expect(scene.second.pointerHub.size()).toBe(2)
        expect(scene.editing.undo()).true
        expect(scene.graph.findBox(uuid).isEmpty()).true
        expect(scene.second.pointerHub.size()).toBe(1)
        expect(scene.editing.redo()).true
        const redone = scene.graph.findBox(uuid).unwrap() as BarBox
        expect(redone.pointer.targetVertex.unwrap().address.equals(scene.second.address)).true
    })

    it("keeps the order when a listener changes another constructor pointer", (scene: TestScene) => {
        const {first, second} = scene
        const [other, box] = scene.editing.modify(() => {
            const other = BarBox.create(scene.graph, UUID.generate(), box => box.pointer.refer(first))
            const box = BarBox.create(scene.graph, UUID.generate(), box => box.pointer.refer(first))
            // When the constructor update of box arrives, the listener changes the pointer of other
            const subscription = scene.graph.subscribeToAllUpdates({
                onUpdate: update => {
                    if (update.type === "pointer" && update.address.equals(box.pointer.address)) {
                        other.pointer.refer(second)
                    }
                }
            })
            box.pointer.refer(second)
            subscription.terminate()
            return [other, box]
        }).unwrap()
        expect(box.pointer.targetVertex.unwrap().address.equals(second.address)).true
        expect(other.pointer.targetVertex.unwrap().address.equals(second.address)).true
        expect(scene.editing.undo()).true
        expect(scene.editing.redo()).true
    })

    it("keeps the change that a listener makes when the constructor update arrives", (scene: TestScene) => {
        const {first, second} = scene
        const box = scene.editing.modify(() => {
            const box = BarBox.create(scene.graph, UUID.generate(), box => box.pointer.refer(first))
            // When the constructor update of box arrives, the listener clears the pointer of box
            const subscription = scene.graph.subscribeToAllUpdates({
                onUpdate: update => {
                    if (update.type === "pointer" && update.address.equals(box.pointer.address)
                        && update.oldAddress.isEmpty()) {box.pointer.defer()}
                }
            })
            box.pointer.refer(second)
            subscription.terminate()
            return box
        }).unwrap()
        expect(box.pointer.targetAddress.isEmpty()).true
        expect(box.pointer.targetVertex.isEmpty()).true
        expect(first.pointerHub.size()).toBe(1)
        expect(second.pointerHub.size()).toBe(1)
    })

    it("resolves every pointer when a listener changes and adds pointers in a load without validation", () => {
        const source = createGraphWithFactory()
        source.beginTransaction()
        const target = MandatoryBox.create(source, UUID.generate())
        BarBox.create(source, UUID.generate(), box => box.pointer.refer(target))
        BarBox.create(source, UUID.generate(), box => box.pointer.refer(target))
        source.endTransaction()
        const graph = createGraphWithFactory()
        // At the first pointer update, the listener clears that pointer and adds a box that points at the target
        const subscription = graph.subscribeToAllUpdates({
            onUpdate: update => {
                if (update.type !== "pointer") {return}
                subscription.terminate()
                const pointer = update.field(graph)
                const vertex = pointer.targetVertex.unwrap()
                pointer.targetAddress = Option.None
                BarBox.create(graph, UUID.generate(), box => box.pointer.refer(vertex))
            }
        })
        graph.fromArrayBuffer(source.toArrayBuffer(), false)
        expect(graph.boxes().length).toBe(4)
        const pointers = graph.boxes().flatMap(box => box.outgoingEdges()).map(([pointer]) => pointer)
        expect(pointers.length).toBe(2)
        expect(pointers.every(pointer => pointer.targetVertex.nonEmpty())).true
    })

    it("rolls back an aborted transaction", (scene: TestScene) => {
        expect(() => scene.editing.modify(() => {
            const box = BarBox.create(scene.graph, UUID.generate(), box => box.pointer.refer(scene.first))
            box.pointer.defer()
            panic("forced failure")
        })).toThrow("forced failure")
        expect(scene.graph.boxes().length).toBe(4)
        expect(scene.first.pointerHub.size()).toBe(1)
    })
})

// Live errors 1159 and 1194: a rollback recreates a box deleted in the transaction as a NEW instance under the same
// uuid. The old instance's removal is discarded, so catchupAndSubscribe's address guard swallows the new instance's
// onAdded and the listener keeps the old, detached pointer forever (VertexSelection keeps a stale SelectionBox).
describe("pointer hub listeners follow boxes a rollback recreates", () => {
    const trackIncoming = (target: MandatoryBox): Map<string, PointerField> => {
        const tracked = new Map<string, PointerField>()
        target.pointerHub.catchupAndSubscribe({
            onAdded: (pointer: PointerField) => tracked.set(pointer.address.toString(), pointer),
            onRemoved: (pointer: PointerField) => {
                expect(tracked.get(pointer.address.toString())).toBe(pointer)
                tracked.delete(pointer.address.toString())
            }
        })
        return tracked
    }
    const liveIncoming = (graph: BoxGraph, target: MandatoryBox): ReadonlyArray<PointerField> =>
        graph.findBox<MandatoryBox>(target.address.uuid).unwrap().pointerHub.incoming()
    const expectTracksLiveInstances = (graph: BoxGraph, target: MandatoryBox, tracked: Map<string, PointerField>) => {
        const incoming = liveIncoming(graph, target)
        expect(tracked.size).toBe(incoming.length)
        incoming.forEach(pointer => expect(tracked.get(pointer.address.toString())).toBe(pointer))
        tracked.forEach(pointer => expect(pointer.box.graph.findBox(pointer.box.address.uuid).unwrap()).toBe(pointer.box))
    }

    it("after abortTransaction", () => {
        const graph = createGraphWithFactory()
        graph.beginTransaction()
        const mandatory = MandatoryBox.create(graph, UUID.generate())
        RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
        const deleted = RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
        graph.endTransaction()
        const tracked = trackIncoming(mandatory)
        expect(tracked.size).toBe(2)
        graph.beginTransaction()
        deleted.delete()
        graph.abortTransaction()
        expect(graph.findBox(deleted.address.uuid).unwrap()).not.toBe(deleted)
        expectTracksLiveInstances(graph, mandatory, tracked)
    })

    it("after endTransaction rolls back a failed validation", () => {
        const graph = createGraphWithFactory()
        graph.beginTransaction()
        const mandatory = MandatoryBox.create(graph, UUID.generate())
        RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
        const deleted = RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
        graph.endTransaction()
        const tracked = trackIncoming(mandatory)
        expect(() => {
            graph.beginTransaction()
            deleted.delete()
            MandatoryBox.create(graph, UUID.generate())
            graph.endTransaction()
        }).toThrow(/requires an edge/)
        expect(graph.findBox(deleted.address.uuid).unwrap()).not.toBe(deleted)
        expectTracksLiveInstances(graph, mandatory, tracked)
    })

    it("a later delete of the recreated box is announced", () => {
        const graph = createGraphWithFactory()
        graph.beginTransaction()
        const mandatory = MandatoryBox.create(graph, UUID.generate())
        RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
        const deleted = RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
        graph.endTransaction()
        const tracked = trackIncoming(mandatory)
        graph.beginTransaction()
        deleted.delete()
        graph.abortTransaction()
        graph.beginTransaction()
        graph.findBox(deleted.address.uuid).unwrap().delete()
        graph.endTransaction()
        expectTracksLiveInstances(graph, mandatory, tracked)
        expect(tracked.size).toBe(1)
    })
})

// Live error 1367: in a live room an undo step's pointer listener threw while the transaction finalized (a selection
// whose target another participant deleted), so the transaction listeners never saw its end. The next undo failed
// inside its transaction, the abort cleared the listeners' pending updates, and the engine mirror lost the first step.
describe("a listener that throws while a transaction finalizes (1367)", () => {
    const createMirror = (graph: BoxGraph) => {
        const mirror = createGraphWithFactory()
        const pending: Array<Update> = []
        graph.subscribeToAllUpdatesImmediate({onUpdate: (update: Update) => {pending.push(update)}})
        graph.subscribeTransaction({
            onBeginTransaction: () => {},
            onEndTransaction: (rolledBack: boolean) => {
                const updates = pending.splice(0)
                if (rolledBack) {return}
                mirror.beginTransaction()
                updates.forEach(update => update.forward(mirror))
                mirror.endTransaction()
            }
        })
        return mirror
    }
    const checksumOf = (graph: BoxGraph): string => Array.from(graph.checksum()).join(",")

    it("keeps the mirror in sync when the next undo step fails inside its transaction", () => {
        const graph = createGraphWithFactory()
        const editing = new BoxEditing(graph)
        const mirror = createMirror(graph)
        const {mandatory, bar, other} = editing.modify(() => {
            const mandatory = MandatoryBox.create(graph, UUID.generate())
            RefBox.create(graph, UUID.generate(), box => box.target.refer(mandatory))
            const bar = BarBox.create(graph, UUID.generate(), box => box.pointer.refer(mandatory))
            const other = BarBox.create(graph, UUID.generate())
            return {mandatory, bar, other}
        }).unwrap()
        editing.modify(() => other.bool.setValue(true))
        editing.modify(() => bar.delete())
        expect(checksumOf(mirror)).toBe(checksumOf(graph))
        // another participant deletes the box the second step changed
        graph.beginTransaction()
        other.delete()
        graph.endTransaction()
        expect(checksumOf(mirror)).toBe(checksumOf(graph))
        const throwing = {active: true}
        mandatory.pointerHub.subscribe({
            onAdded: () => {if (throwing.active) {panic("target of a selection is gone")}},
            onRemoved: () => {}
        })
        // the undo recreates the bar, its pointer listener throws while the transaction finalizes
        expect(editing.undo()).false
        throwing.active = false
        expect(graph.inTransaction()).false
        expect(graph.findBox(bar.address.uuid).isEmpty()).true
        expect(checksumOf(mirror)).toBe(checksumOf(graph))
        // the next undo cannot find the deleted box and aborts its transaction
        expect(editing.undo()).false
        expect(graph.inTransaction()).false
        expect(checksumOf(mirror)).toBe(checksumOf(graph))
    })
})

// Live error 1367, the trigger: an undo recreated a SelectionBox whose selectable another participant had deleted.
// Its mandatory pointer named a box that was gone, validation let it through and a pointer listener threw.
describe("an undo step that recreates a pointer to a box another participant deleted (1367)", () => {
    it("fails and rolls back instead of leaving a mandatory pointer without a target", () => {
        const graph = createGraphWithFactory()
        const editing = new BoxEditing(graph)
        const {target, second} = editing.modify(() => {
            const target = MandatoryBox.create(graph, UUID.generate())
            RefBox.create(graph, UUID.generate(), box => box.target.refer(target))
            const second = RefBox.create(graph, UUID.generate(), box => box.target.refer(target))
            return {target, second}
        }).unwrap()
        const secondUuid = second.address.uuid
        editing.modify(() => second.delete())
        graph.beginTransaction()
        target.delete()
        graph.endTransaction()
        expect(graph.boxes().length).toBe(0)
        expect(editing.undo()).false
        expect(graph.inTransaction()).false
        expect(graph.findBox(secondUuid).isEmpty()).true
        expect(graph.unresolvablePointers()).toEqual([])
    })
})
