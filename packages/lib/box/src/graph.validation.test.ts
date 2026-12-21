import {describe, expect, it, vi} from "vitest"
import {Maybe, Option, panic, Procedure, safeExecute, UUID} from "@opendaw/lib-std"
import {Messenger} from "@opendaw/lib-runtime"
import {Box, BoxConstruct} from "./box"
import {BoxEditing} from "./editing"
import {Field} from "./field"
import {BoxGraph} from "./graph"
import {PointerField} from "./pointer"
import {Int32Field} from "./primitive"
import {SyncSource} from "./sync-source"
import {optimizeUpdates, PrimitiveUpdate, Update} from "./updates"
import {NoPointers, VertexVisitor} from "./vertex"

// #642: a check registered with subscribeValidation runs at the end of every transaction, with the pointers of the
// boxes created in it resolved, and an error rolls the whole transaction back before anyone hears of it.

enum PointerType {Item = "Item", Host = "Host"}

interface TestVisitor<R = void> extends VertexVisitor<R> {
    visitHostBox?(box: HostBox): R
    visitItemBox?(box: ItemBox): R
    visitAnchorBox?(box: AnchorBox): R
}

type HostBoxFields = { 1: Field<PointerType.Item> }

class HostBox extends Box<PointerType.Host, HostBoxFields> {
    static create(graph: BoxGraph, uuid: UUID.Bytes, constructor?: Procedure<HostBox>): HostBox {
        return graph.stageBox(new HostBox({uuid, graph, name: "HostBox", pointerRules: {accepts: [PointerType.Host], mandatory: false}}), constructor)
    }

    private constructor(construct: BoxConstruct<PointerType.Host>) {super(construct)}

    protected initializeFields(): HostBoxFields {
        return {
            1: Field.hook({
                parent: this, fieldKey: 1, fieldName: "items", deprecated: false,
                pointerRules: {accepts: [PointerType.Item], mandatory: false}
            })
        }
    }

    accept<R>(visitor: TestVisitor<R>): Maybe<R> {return safeExecute(visitor.visitHostBox, this)}
    get tags(): Readonly<Record<string, string | number | boolean>> {return {}}
    get items(): Field<PointerType.Item> {return this.getField(1)}
}

type ItemBoxFields = { 1: PointerField<PointerType.Item>, 2: Int32Field }

class ItemBox extends Box<PointerType.Item, ItemBoxFields> {
    static create(graph: BoxGraph, uuid: UUID.Bytes, constructor?: Procedure<ItemBox>): ItemBox {
        return graph.stageBox(new ItemBox({uuid, graph, name: "ItemBox", pointerRules: NoPointers}), constructor)
    }

    private constructor(construct: BoxConstruct<PointerType.Item>) {super(construct)}

    protected initializeFields(): ItemBoxFields {
        return {
            1: PointerField.create({parent: this, fieldKey: 1, fieldName: "owner", deprecated: false, pointerRules: NoPointers},
                PointerType.Item, false),
            2: Int32Field.create({parent: this, fieldKey: 2, fieldName: "position", deprecated: false, pointerRules: NoPointers},
                "any", "ppqn")
        }
    }

    accept<R>(visitor: TestVisitor<R>): Maybe<R> {return safeExecute(visitor.visitItemBox, this)}
    get tags(): Readonly<Record<string, string | number | boolean>> {return {}}
    get owner(): PointerField<PointerType.Item> {return this.getField(1)}
    get position(): Int32Field {return this.getField(2)}
}

// a box that must be pointed at, so the edge validation can fail beside the validators
type AnchorBoxFields = { 1: Int32Field }

class AnchorBox extends Box<PointerType.Host, AnchorBoxFields> {
    static create(graph: BoxGraph, uuid: UUID.Bytes, constructor?: Procedure<AnchorBox>): AnchorBox {
        return graph.stageBox(new AnchorBox({uuid, graph, name: "AnchorBox", pointerRules: {accepts: [PointerType.Host], mandatory: true}}), constructor)
    }

    private constructor(construct: BoxConstruct<PointerType.Host>) {super(construct)}

    protected initializeFields(): AnchorBoxFields {
        return {1: Int32Field.create({parent: this, fieldKey: 1, fieldName: "value", deprecated: false, pointerRules: NoPointers}, "any", "")}
    }

    accept<R>(visitor: TestVisitor<R>): Maybe<R> {return safeExecute(visitor.visitAnchorBox, this)}
    get tags(): Readonly<Record<string, string | number | boolean>> {return {}}
    get value(): Int32Field {return this.getField(1)}
}

const createGraph = () => new BoxGraph<any>(Option.wrap((name: keyof any, graph: BoxGraph, uuid: UUID.Bytes, constructor: Procedure<Box>) => {
    switch (name) {
        case "HostBox": return HostBox.create(graph, uuid, constructor as Procedure<HostBox>)
        case "ItemBox": return ItemBox.create(graph, uuid, constructor as Procedure<ItemBox>)
        case "AnchorBox": return AnchorBox.create(graph, uuid, constructor as Procedure<AnchorBox>)
        default: return panic(`unknown ${String(name)}`)
    }
}))

const itemsOf = (host: HostBox): Array<ItemBox> => host.items.pointerHub.incoming()
    .map(({box}) => box).filter((box): box is ItemBox => box instanceof ItemBox)

const positionsOf = (host: HostBox): Array<number> => itemsOf(host).map(item => item.position.getValue()).sort((a, b) => a - b)

// the rule under test: no two items of one host on the same position
const uniquePositions = (graph: BoxGraph) => (): Option<Error> => {
    for (const box of graph.boxes()) {
        if (!(box instanceof HostBox)) {continue}
        const positions = positionsOf(box)
        if (new Set(positions).size !== positions.length) {return Option.wrap(new Error(`collision on ${box.address.toString()}`))}
    }
    return Option.None
}

const addItem = (graph: BoxGraph, host: HostBox, position: number): ItemBox =>
    ItemBox.create(graph, UUID.generate(), box => {
        box.owner.refer(host.items)
        box.position.setValue(position)
    })

const setup = (positions: ReadonlyArray<number> = [0, 100, 200]) => {
    const graph = createGraph()
    graph.beginTransaction()
    const host = HostBox.create(graph, UUID.generate())
    const items = positions.map(position => addItem(graph, host, position))
    graph.endTransaction()
    const validator = vi.fn(uniquePositions(graph))
    const subscription = graph.subscribeValidation(validator)
    return {graph, host, items, validator, subscription}
}

const snapshot = (graph: BoxGraph) => JSON.stringify(graph.toJSON())

const transact = (graph: BoxGraph, procedure: () => void) => {
    graph.beginTransaction()
    procedure()
    graph.endTransaction()
}

describe("BoxGraph.subscribeValidation", () => {
    describe("a passing validator", () => {
        it("lets the transaction through and is called once per transaction", () => {
            const {graph, host, validator} = setup()
            transact(graph, () => addItem(graph, host, 300))
            expect(positionsOf(host)).toEqual([0, 100, 200, 300])
            expect(validator).toHaveBeenCalledTimes(1)
            transact(graph, () => {})
            expect(validator).toHaveBeenCalledTimes(2)
        })

        it("dispatches the updates of the transaction to the update listeners", () => {
            const {graph, host} = setup()
            const updates: Array<Update> = []
            graph.subscribeToAllUpdates({onUpdate: update => updates.push(update)})
            transact(graph, () => addItem(graph, host, 300))
            expect(updates.length).toBeGreaterThan(0)
        })

        it("sees the state at the end of the transaction, not on the way there", () => {
            const {graph, host, items: [first, second]} = setup()
            transact(graph, () => {
                first.position.setValue(100)
                second.position.setValue(0)
            })
            expect(positionsOf(host)).toEqual([0, 100, 200])
        })

        it("lets a collision through that the same transaction resolves again", () => {
            const {graph, host, items: [, second, third]} = setup()
            transact(graph, () => {
                third.position.setValue(100)
                second.position.setValue(150)
            })
            expect(positionsOf(host)).toEqual([0, 100, 150])
        })

        it("sees the pointers of boxes created in the same transaction resolved", () => {
            const {graph, host} = setup([])
            const seen: Array<number> = []
            graph.subscribeValidation(() => {
                seen.push(itemsOf(host).length)
                return Option.None
            })
            transact(graph, () => {
                addItem(graph, host, 0)
                addItem(graph, host, 1)
            })
            expect(seen).toEqual([2])
        })

        it("sees a deleted box gone", () => {
            const {graph, host, items: [first]} = setup()
            const seen: Array<number> = []
            graph.subscribeValidation(() => {
                seen.push(itemsOf(host).length)
                return Option.None
            })
            transact(graph, () => first.delete())
            expect(seen).toEqual([2])
        })
    })

    describe("a rejecting validator", () => {
        it("throws its own error from endTransaction", () => {
            const {graph, items: [first]} = setup()
            const error = new Error("rejected")
            graph.subscribeValidation(() => first.position.getValue() === 50 ? Option.wrap(error) : Option.None)
            graph.beginTransaction()
            first.position.setValue(50)
            expect(() => graph.endTransaction()).toThrow(error)
        })

        it("leaves the graph out of the transaction", () => {
            const {graph, items: [first]} = setup()
            graph.beginTransaction()
            first.position.setValue(100)
            expect(() => graph.endTransaction()).toThrow(/collision/)
            expect(graph.inTransaction()).false
        })

        it("rolls back a primitive change", () => {
            const {graph, host, items: [first]} = setup()
            expect(() => transact(graph, () => first.position.setValue(100))).toThrow(/collision/)
            expect(first.position.getValue()).toBe(0)
            expect(positionsOf(host)).toEqual([0, 100, 200])
        })

        it("rolls back a new box", () => {
            const {graph, host} = setup()
            const count = graph.boxes().length
            const state: { uuid: Option<UUID.Bytes> } = {uuid: Option.None}
            expect(() => transact(graph, () => {state.uuid = Option.wrap(addItem(graph, host, 100).address.uuid)})).toThrow(/collision/)
            expect(graph.boxes().length).toBe(count)
            expect(graph.findBox(state.uuid.unwrap("uuid")).isEmpty()).true
            expect(itemsOf(host)).toHaveLength(3)
        })

        it("rolls back a pointer change", () => {
            const {graph, host, items: [first]} = setup()
            graph.beginTransaction()
            const other = HostBox.create(graph, UUID.generate())
            addItem(graph, other, 0)
            graph.endTransaction()
            expect(() => transact(graph, () => first.owner.refer(other.items))).toThrow(/collision/)
            expect(first.owner.targetAddress.unwrap("owner").equals(host.items.address)).true
            expect(itemsOf(host)).toHaveLength(3)
            expect(itemsOf(other)).toHaveLength(1)
        })

        it("rolls back a deletion, the box and its pointer come back", () => {
            const {graph, host, items: [first]} = setup()
            const uuid = first.address.uuid
            graph.subscribeValidation(() => graph.findBox(uuid).isEmpty() ? Option.wrap(new Error("deleted")) : Option.None)
            expect(() => transact(graph, () => first.delete())).toThrow(/deleted/)
            const restored = graph.findBox(uuid).unwrap("restored")
            expect(restored).toBeInstanceOf(ItemBox)
            expect(positionsOf(host)).toEqual([0, 100, 200])
        })

        it("resolves the pointers of a box the rollback brings back, nothing leaks into the next transaction", () => {
            const {graph, host, items: [first, second]} = setup()
            const uuid = first.address.uuid
            expect(() => transact(graph, () => {
                first.delete()
                second.position.setValue(200)
            })).toThrow(/collision/)
            const restored = graph.findBox(uuid).unwrap("restored")
            expect(restored).toBeInstanceOf(ItemBox)
            expect((restored as ItemBox).owner.targetVertex.nonEmpty()).true
            const updates: Array<Update> = []
            graph.subscribeToAllUpdates({onUpdate: update => updates.push(update)})
            transact(graph, () => second.position.setValue(150))
            expect(updates.map(update => update.type)).toEqual(["primitive"])
            expect(itemsOf(host)).toHaveLength(3)
        })

        it("brings back a host and its item deleted together, wired as before", () => {
            const {graph, host} = setup()
            graph.beginTransaction()
            const other = HostBox.create(graph, UUID.generate())
            const item = addItem(graph, other, 0)
            graph.endTransaction()
            const [hostUuid, itemUuid] = [other.address.uuid, item.address.uuid]
            expect(() => transact(graph, () => {
                item.owner.defer()
                other.delete()
                item.delete()
                addItem(graph, host, 100)
            })).toThrow(/collision/)
            const restoredHost = graph.findBox(hostUuid).unwrap("host") as HostBox
            const restoredItem = graph.findBox(itemUuid).unwrap("item") as ItemBox
            expect(restoredItem.owner.targetVertex.unwrap("owner").address.equals(restoredHost.items.address)).true
            expect(itemsOf(restoredHost)).toEqual([restoredItem])
            const updates: Array<Update> = []
            graph.subscribeToAllUpdates({onUpdate: update => updates.push(update)})
            transact(graph, () => restoredItem.position.setValue(5))
            expect(updates.map(update => update.type)).toEqual(["primitive"])
        })

        it("tells the pointer hub listeners about a box the rollback brings back", () => {
            const {graph, host, items: [first, second]} = setup()
            const live = new Set<PointerField>(host.items.pointerHub.incoming())
            host.items.pointerHub.subscribe({
                onAdded: pointer => live.add(pointer),
                onRemoved: pointer => live.delete(pointer)
            })
            expect(() => transact(graph, () => {
                first.delete()
                second.position.setValue(200)
            })).toThrow(/collision/)
            const restored = graph.findBox(first.address.uuid).unwrap("restored") as ItemBox
            expect(live.has(restored.owner)).true
            expect(live.size).toBe(3)
        })

        it("restores a mixed transaction exactly", () => {
            const {graph, host, items: [first, second, third]} = setup()
            const before = snapshot(graph)
            const checksum = graph.checksum()
            expect(() => transact(graph, () => {
                addItem(graph, host, 300)
                second.delete()
                third.position.setValue(250)
                first.position.setValue(300)
            })).toThrow(/collision/)
            expect(snapshot(graph)).toBe(before)
            expect(graph.checksum()).toEqual(checksum)
        })

        it("leaves the update listeners with changes that cancel out", () => {
            const {graph, host, items: [first]} = setup()
            const updates: Array<Update> = []
            graph.subscribeToAllUpdates({onUpdate: update => updates.push(update)})
            expect(() => transact(graph, () => {
                addItem(graph, host, 400)
                first.position.setValue(100)
            })).toThrow(/collision/)
            const remaining = optimizeUpdates(updates)
            expect(remaining.every(update => update instanceof PrimitiveUpdate && update.address.equals(first.position.address))).true
            expect(remaining.map(update => update instanceof PrimitiveUpdate ? update.newValue : NaN)).toEqual([100, 0])
        })

        it("ends the transaction for its listeners as rolled back", () => {
            const {graph, items: [first]} = setup()
            const ends: Array<boolean> = []
            graph.subscribeTransaction({onBeginTransaction: () => {}, onEndTransaction: rolledBack => ends.push(rolledBack)})
            expect(() => transact(graph, () => first.position.setValue(100))).toThrow(/collision/)
            transact(graph, () => first.position.setValue(50))
            expect(ends).toEqual([true, false])
        })

        it("leaves the observers of a field with its value", () => {
            const {graph, items: [first]} = setup()
            const values: Array<number> = []
            first.position.subscribe(owner => values.push(owner.getValue()))
            expect(() => transact(graph, () => first.position.setValue(100))).toThrow(/collision/)
            expect(first.position.getValue()).toBe(0)
            expect(values.length === 0 || values[values.length - 1] === 0).true
        })

        it("is not called again for the rollback", () => {
            const {graph, items: [first], validator} = setup()
            expect(() => transact(graph, () => first.position.setValue(100))).toThrow(/collision/)
            expect(validator).toHaveBeenCalledTimes(1)
        })

        it("keeps the graph usable: valid and invalid transactions alternate twenty times", () => {
            const {graph, host, items: [first]} = setup()
            for (let round = 0; round < 20; round++) {
                expect(() => transact(graph, () => first.position.setValue(100))).toThrow(/collision/)
                transact(graph, () => first.position.setValue(round + 1))
                expect(first.position.getValue()).toBe(round + 1)
            }
            expect(positionsOf(host)).toEqual([20, 100, 200])
        })

        it("rejects a whole batch of edits when one of them collides", () => {
            const {graph, host} = setup([])
            expect(() => transact(graph, () => {
                for (let index = 0; index < 50; index++) {addItem(graph, host, index)}
                addItem(graph, host, 25)
            })).toThrow(/collision/)
            expect(itemsOf(host)).toHaveLength(0)
        })
    })

    describe("several validators", () => {
        it("run in the order they subscribed, and the first error wins", () => {
            const {graph, items: [first]} = setup()
            const calls: Array<string> = []
            graph.subscribeValidation(() => {
                calls.push("second")
                return Option.wrap(new Error("second"))
            })
            graph.subscribeValidation(() => {
                calls.push("third")
                return Option.wrap(new Error("third"))
            })
            expect(() => transact(graph, () => first.position.setValue(1))).toThrow(/second/)
            expect(calls).toEqual(["second"])
            expect(first.position.getValue()).toBe(0)
        })

        it("roll back when a later one rejects after an earlier one passed", () => {
            const {graph, items: [first], validator} = setup()
            graph.subscribeValidation(() => first.position.getValue() === 7 ? Option.wrap(new Error("seven")) : Option.None)
            expect(() => transact(graph, () => first.position.setValue(7))).toThrow(/seven/)
            expect(validator).toHaveBeenCalledTimes(1)
            expect(first.position.getValue()).toBe(0)
        })
    })

    describe("a validator that throws", () => {
        it("counts as a rejection: rolled back, rethrown, out of the transaction", () => {
            const {graph, items: [first]} = setup()
            graph.subscribeValidation(() => {throw new Error("broken")})
            expect(() => transact(graph, () => first.position.setValue(1))).toThrow(/broken/)
            expect(graph.inTransaction()).false
            expect(first.position.getValue()).toBe(0)
        })

        it("rethrows a thrown non-error value as it is", () => {
            const {graph, items: [first]} = setup()
            graph.subscribeValidation(() => {throw "plain"})
            graph.beginTransaction()
            first.position.setValue(1)
            expect(() => graph.endTransaction()).toThrow("plain")
            expect(first.position.getValue()).toBe(0)
        })
    })

    describe("a validator that changes the graph", () => {
        const writers: ReadonlyArray<[string, (graph: BoxGraph, host: HostBox, item: ItemBox) => void]> = [
            ["sets a primitive", (_graph, _host, item) => item.position.setValue(999)],
            ["changes a pointer", (_graph, _host, item) => item.owner.defer()],
            ["creates a box", (graph, host) => addItem(graph, host, 999)],
            ["deletes a box", (_graph, _host, item) => item.delete()]
        ]
        for (const [name, write] of writers) {
            it(`is refused when it ${name}, and the transaction rolls back`, () => {
                const {graph, host, items: [first, second]} = setup()
                const before = snapshot(graph)
                const writer = graph.subscribeValidation(() => {
                    write(graph, host, second)
                    return Option.None
                })
                expect(() => transact(graph, () => first.position.setValue(50))).toThrow(/must not change the graph/)
                expect(snapshot(graph)).toBe(before)
                expect(graph.inTransaction()).false
                writer.terminate()
                transact(graph, () => first.position.setValue(50))
                expect(first.position.getValue()).toBe(50)
            })
        }

        it("leaves the graph writable once refused", () => {
            const {graph, items: [first]} = setup()
            const writer = graph.subscribeValidation(() => {
                first.position.setValue(7)
                return Option.None
            })
            expect(() => transact(graph, () => first.position.setValue(50))).toThrow(/must not change the graph/)
            writer.terminate()
            transact(graph, () => first.position.setValue(60))
            expect(first.position.getValue()).toBe(60)
        })
    })

    describe("subscriptions", () => {
        it("stop calling a terminated validator", () => {
            const {graph, items: [first], validator, subscription} = setup()
            subscription.terminate()
            transact(graph, () => first.position.setValue(100))
            expect(validator).not.toHaveBeenCalled()
            expect(first.position.getValue()).toBe(100)
        })

        it("terminate twice without harm", () => {
            const {subscription} = setup()
            subscription.terminate()
            expect(() => subscription.terminate()).not.toThrow()
        })

        it("let a validator terminate itself while it runs, the others still run", () => {
            const {graph, items: [first], validator} = setup()
            const later = vi.fn(() => Option.None)
            const self = graph.subscribeValidation(() => {
                self.terminate()
                return Option.None
            })
            graph.subscribeValidation(later)
            transact(graph, () => first.position.setValue(1))
            transact(graph, () => first.position.setValue(2))
            expect(validator).toHaveBeenCalledTimes(2)
            expect(later).toHaveBeenCalledTimes(2)
        })

        it("hold the same validator twice, one terminate removes one", () => {
            const {graph, items: [first]} = setup()
            const twice = vi.fn(() => Option.None)
            const one = graph.subscribeValidation(twice)
            graph.subscribeValidation(twice)
            transact(graph, () => first.position.setValue(1))
            one.terminate()
            transact(graph, () => first.position.setValue(2))
            expect(twice).toHaveBeenCalledTimes(3)
        })
    })

    describe("other ways a transaction ends", () => {
        it("abortTransaction does not validate", () => {
            const {graph, items: [first], validator} = setup()
            graph.beginTransaction()
            first.position.setValue(100)
            graph.abortTransaction()
            expect(validator).not.toHaveBeenCalled()
            expect(first.position.getValue()).toBe(0)
        })

        it("a failing edge validation wins, the validators are not asked", () => {
            const {graph, validator} = setup()
            expect(() => transact(graph, () => AnchorBox.create(graph, UUID.generate()))).toThrow(/requires an edge/)
            expect(validator).not.toHaveBeenCalled()
        })

        it("fromJSON validates, so loading a collision is rejected", () => {
            const {graph, host} = setup([0, 0])
            const json = graph.toJSON()
            const target = createGraph()
            target.subscribeValidation(uniquePositions(target))
            expect(() => target.fromJSON(json)).toThrow(/collision/)
            expect(target.boxes()).toHaveLength(0)
            expect(positionsOf(host)).toEqual([0, 0])
        })

        it("fromJSON without validation loads it", () => {
            const {graph} = setup([0, 0])
            const target = createGraph()
            const validator = vi.fn(uniquePositions(target))
            target.subscribeValidation(validator)
            target.fromJSON(graph.toJSON(), false)
            expect(target.boxes()).toHaveLength(3)
            expect(validator).not.toHaveBeenCalled()
        })

        it("fromArrayBuffer validates the same way", () => {
            const {graph} = setup([5, 5])
            const target = createGraph()
            target.subscribeValidation(uniquePositions(target))
            expect(() => target.fromArrayBuffer(graph.toArrayBuffer())).toThrow(/collision/)
            expect(target.boxes()).toHaveLength(0)
        })
    })

    describe("with BoxEditing", () => {
        const editingSetup = () => {
            const context = setup()
            const editing = new BoxEditing(context.graph)
            return {...context, editing}
        }

        it("a rejected modify throws and adds no undo step", () => {
            const {editing, items: [first]} = editingSetup()
            expect(editing.canUndo()).false
            expect(() => editing.modify(() => first.position.setValue(100))).toThrow(/collision/)
            expect(editing.canUndo()).false
            expect(first.position.getValue()).toBe(0)
        })

        it("undo after a rejected modify takes back the edit before it, and only that", () => {
            const {editing, host, items: [first]} = editingSetup()
            editing.modify(() => first.position.setValue(50))
            expect(() => editing.modify(() => first.position.setValue(100))).toThrow(/collision/)
            expect(editing.undo()).true
            expect(positionsOf(host)).toEqual([0, 100, 200])
            expect(editing.canUndo()).false
        })

        it("a rejected modify keeps the redo step", () => {
            const {editing, items: [first]} = editingSetup()
            editing.modify(() => first.position.setValue(50))
            editing.undo()
            expect(editing.canRedo()).true
            expect(() => editing.modify(() => first.position.setValue(100))).toThrow(/collision/)
            expect(editing.canRedo()).true
            expect(editing.redo()).true
            expect(first.position.getValue()).toBe(50)
        })

        it("a rejected modify keeps the pending edit before it", () => {
            const {editing, items: [first, second]} = editingSetup()
            editing.modify(() => second.position.setValue(150), false)
            expect(() => editing.modify(() => first.position.setValue(150))).toThrow(/collision/)
            editing.mark()
            expect(second.position.getValue()).toBe(150)
            expect(editing.undo()).true
            expect(second.position.getValue()).toBe(100)
        })

        it("a rejected append throws and changes nothing", () => {
            const {editing, items: [first]} = editingSetup()
            editing.modify(() => first.position.setValue(50))
            expect(() => editing.append(() => first.position.setValue(100))).toThrow(/collision/)
            expect(first.position.getValue()).toBe(50)
            expect(editing.undo()).true
            expect(first.position.getValue()).toBe(0)
        })

        it("later edits work after a rejected one", () => {
            const {editing, host, items: [first]} = editingSetup()
            expect(() => editing.modify(() => first.position.setValue(100))).toThrow(/collision/)
            editing.modify(() => first.position.setValue(10))
            editing.modify(() => addItem(editing.graph, host, 20))
            expect(positionsOf(host)).toEqual([10, 20, 100, 200])
            expect(editing.undo()).true
            expect(editing.undo()).true
            expect(positionsOf(host)).toEqual([0, 100, 200])
        })

        it("an undo that the validator rejects is dropped and leaves the graph as it is", () => {
            const {graph, editing, items: [first]} = editingSetup()
            editing.modify(() => first.position.setValue(50))
            const blocking = graph.subscribeValidation(() => first.position.getValue() === 0 ? Option.wrap(new Error("no zero")) : Option.None)
            expect(editing.undo()).false
            expect(first.position.getValue()).toBe(50)
            blocking.terminate()
            expect(editing.canUndo()).false
        })
    })

    describe("with a SyncSource", () => {
        const syncSetup = () => {
            const context = setup()
            const sent: Array<unknown> = []
            const port = {postMessage: (message: unknown) => sent.push(message), onmessage: null, onmessageerror: null}
            const source = new SyncSource(context.graph, Messenger.for(port))
            return {...context, sent, source}
        }

        it("sends nothing for a rejected transaction", () => {
            const {graph, host, items: [first], sent, source} = syncSetup()
            expect(() => transact(graph, () => {
                first.position.setValue(100)
                addItem(graph, host, 300)
            })).toThrow(/collision/)
            expect(sent).toEqual([])
            source.terminate()
        })

        it("sends the next valid transaction without the rejected changes", () => {
            const {graph, items: [first, second], sent, source} = syncSetup()
            expect(() => transact(graph, () => first.position.setValue(100))).toThrow(/collision/)
            transact(graph, () => second.position.setValue(150))
            expect(sent).toHaveLength(1)
            expect(first.position.getValue()).toBe(0)
            source.terminate()
        })
    })
})
