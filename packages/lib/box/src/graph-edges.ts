import {Arrays, Func, isDefined, isInstanceOf, Option, panic, SortedSet, UUID} from "@opendaw/lib-std"
import {Address} from "./address"
import {PointerField} from "./pointer"
import {Vertex} from "./vertex"
import {Box} from "./box"
import {GraphValidationError} from "./graph-validation-error"

export class GraphEdges {
    readonly #requiresTarget: SortedSet<Address, PointerField>
    readonly #requiresPointer: SortedSet<Address, Vertex>
    readonly #requiresExclusive: SortedSet<Address, Vertex>
    readonly #incoming: SortedSet<Address, [Address, Array<PointerField>]>
    readonly #outgoing: SortedSet<Address, [PointerField, Address]>
    readonly #affected: SortedSet<UUID.Bytes, UUID.Bytes>

    constructor() {
        this.#requiresTarget = Address.newSet<PointerField>(source => source.address)
        this.#requiresPointer = Address.newSet<Vertex>(vertex => vertex.address)
        this.#requiresExclusive = Address.newSet<Vertex>(vertex => vertex.address)
        this.#incoming = Address.newSet<[Address, Array<PointerField>]>(([address]) => address)
        this.#outgoing = Address.newSet<[PointerField, Address]>(([source]) => source.address)
        this.#affected = UUID.newSet<UUID.Bytes>(uuid => uuid)
    }

    watchVertex(vertex: Vertex | PointerField): void {
        if (isInstanceOf(vertex, PointerField)) {
            if (!vertex.mandatory) {
                return panic("watchVertex called but has no edge requirement")
            }
            this.#requiresTarget.add(vertex)
        } else {
            const {mandatory, exclusive} = vertex.pointerRules
            if (!mandatory && !exclusive) {
                return panic("watchVertex called but has no edge requirement")
            }
            if (mandatory) {
                this.#requiresPointer.add(vertex)
            }
            if (exclusive) {
                this.#requiresExclusive.add(vertex)
            }
        }
        this.#affected.add(vertex.address.uuid)
    }

    unwatchVerticesOf(...boxes: ReadonlyArray<Box>): void {
        const map: Func<Vertex, UUID.Bytes> = ({box: {address: {uuid}}}) => uuid
        for (const {address: {uuid}} of boxes) {
            this.#removeSameBox(this.#requiresTarget, uuid, map)
            this.#removeSameBox(this.#requiresPointer, uuid, map)
            this.#removeSameBox(this.#requiresExclusive, uuid, map)
        }
        for (const box of boxes) {
            const outgoingLinks = this.outgoingEdgesOf(box)
            if (outgoingLinks.length > 0) {
                return panic(`${box} has outgoing edges: ${outgoingLinks.map(([source, target]) =>
                    `[${source.toString()}, ${target.toString()}]`)}`)
            }
            const incomingPointers = this.incomingEdgesOf(box)
            if (incomingPointers.length > 0) {
                return panic(`${box} has incoming edges from: ${incomingPointers.map((source: PointerField) =>
                    source.toString())}`)
            }
        }
    }

    // Removes the watch registrations of a box that never entered the graph (failed construction).
    // Unlike unwatchVerticesOf, this must not assert on remaining edges — other boxes created in the
    // same (doomed) transaction may still point at the failed box until the rollback disconnects them.
    forgetVerticesOf(box: Box): void {
        const map: Func<Vertex, UUID.Bytes> = ({box: {address: {uuid}}}) => uuid
        const {address: {uuid}} = box
        this.#removeSameBox(this.#requiresTarget, uuid, map)
        this.#removeSameBox(this.#requiresPointer, uuid, map)
        this.#removeSameBox(this.#requiresExclusive, uuid, map)
    }

    connect(source: PointerField, target: Address): void {
        this.#outgoing.add([source, target])
        this.#incoming.opt(target).match<void>({
            none: () => this.#incoming.add([target, [source]]),
            some: ([, sources]) => sources.push(source)
        })
        this.#affected.add(source.address.uuid)
        this.#affected.add(target.uuid)
    }

    disconnect(source: PointerField): void {
        const [, target] = this.#outgoing.removeByKey(source.address)
        const [, sources] = this.#incoming.get(target, "incoming by address")
        Arrays.remove(sources, source)
        if (sources.length === 0) {this.#incoming.removeByKey(target)}
        this.#affected.add(source.address.uuid)
        this.#affected.add(target.uuid)
    }

    isConnected(source: PointerField, target: Address): boolean {
        return this.#outgoing.opt(source.address).mapOr(([, actualTarget]) => actualTarget.equals(target), false)
    }

    outgoingEdgesOf(box: Box): ReadonlyArray<[PointerField, Address]> {
        return this.#collectSameBox(this.#outgoing, box.address.uuid, ([{box: {address: {uuid}}}]) => uuid)
    }

    incomingEdgesOf(vertex: Box | Vertex): ReadonlyArray<PointerField> {
        if (vertex.isBox()) {
            return this.#collectSameBox(this.#incoming, vertex.address.uuid, ([{uuid}]) => uuid)
                .flatMap(([_, pointers]) => pointers)
        } else {
            return this.#incoming.opt(vertex.address).mapOr(([_, pointers]) => pointers, Arrays.empty())
        }
    }

    // Every mandatory pointer in the graph is registered here, so this is the authoritative answer to
    // "who is missing a required target" without walking (possibly nested) fields box by box.
    unsatisfiedMandatoryPointers(): ReadonlyArray<PointerField> {
        return this.#requiresTarget.values().filter(pointer => pointer.isEmpty())
    }

    // The counterpart for what must be pointed at, by the rule `tryValidateAffected` checks
    unsatisfiedMandatoryTargets(): ReadonlyArray<Vertex> {
        return this.#requiresPointer.values().filter(({pointerHub, graph, box}) => pointerHub.isEmpty() && !graph.isReferredUnseen(box))
    }

    overflowingExclusives(): ReadonlyArray<Vertex> {
        return this.#requiresExclusive.values().filter(vertex => vertex.pointerHub.size() > 1)
    }

    clearAffected(): void {this.#affected.clear()}

    // resolved = true also rejects a mandatory pointer naming a box that is gone (undo and redo, 1367)
    tryValidateAffected(resolved: boolean = false): Option<Error> {
        const map: Func<Vertex, UUID.Bytes> = ({box: {address: {uuid}}}) => uuid
        for (const uuid of this.#affected.values()) {
            const pointers = this.#collectSameBox(this.#requiresTarget, uuid, map)
            for (const pointer of pointers) {
                if (pointer.isEmpty() || (resolved && pointer.targetVertex.isEmpty())) {
                    this.#affected.clear()
                    if (pointer.mandatory) {
                        return Option.wrap(new GraphValidationError(`Pointer ${pointer.toString()} requires an edge.`))
                    } else {
                        return Option.wrap(new Error(`Illegal state: ${pointer} has no edge requirements.`))
                    }
                }
            }
            const targets = this.#collectSameBox(this.#requiresPointer, uuid, map)
            for (const target of targets) {
                if (target.pointerHub.isEmpty() && !target.graph.isReferredUnseen(target.box)) {
                    this.#affected.clear()
                    if (target.pointerRules.mandatory) {
                        return Option.wrap(new GraphValidationError(`Target ${target.toString()} requires an edge.`))
                    } else {
                        return Option.wrap(new Error(`Illegal state: ${target} has no edge requirements.`))
                    }
                }
            }
            const exclusives = this.#collectSameBox(this.#requiresExclusive, uuid, map)
            for (const target of exclusives) {
                const count = target.pointerHub.size()
                if (count > 1) {
                    this.#affected.clear()
                    return Option.wrap(new GraphValidationError(`Target ${target.toString()} is exclusive but has ${count} incoming pointers.`))
                }
            }
        }
        this.#affected.clear()
        return Option.None
    }

    validateRequirements(): void {
        // TODO I removed the assertions because they were too slow in busy graphs.
        //  I tried to use a Set<Box> in BoxGraph, but that wasn't faster than the SortedSet.
        //  We could just use a boolean in Box, but it could be set from the outside world and break it.
        //  Claude suggest to use dirty sets, but I am too lazy to implement it right now.
        // const now = performance.now()
        this.#requiresTarget.forEach(pointer => {
            // assert(pointer.isAttached(), `Pointer ${pointer.address.toString()} is not attached`)
            if (pointer.isEmpty()) {
                if (pointer.mandatory) {
                    console.warn(`[GraphEdges] Validation failed: Pointer ${pointer.toString()} requires an edge.`)
                    return panic(new GraphValidationError(`Pointer ${pointer.toString()} requires an edge.`))
                } else {
                    return panic(`Illegal state: ${pointer} has no edge requirements.`)
                }
            }
        })
        this.#requiresPointer.forEach(target => {
            // assert(target.isAttached(), `Target ${target.address.toString()} is not attached`)
            if (target.pointerHub.isEmpty() && !target.graph.isReferredUnseen(target.box)) {
                if (target.pointerRules.mandatory) {
                    console.warn(target)
                    console.warn(`[GraphEdges] Validation failed: Target ${target.toString()} requires an edge.`)
                    return panic(new GraphValidationError(`Target ${target.toString()} requires an edge.`))
                } else {
                    return panic(`Illegal state: ${target} has no edge requirements.`)
                }
            }
        })
        this.#requiresExclusive.forEach(target => {
            const count = target.pointerHub.size()
            if (count > 1) {
                console.warn(`[GraphEdges] Validation failed: Target ${target.toString()} is exclusive but has ${count} incoming pointers.`)
                return panic(new GraphValidationError(`Target ${target.toString()} is exclusive but has ${count} incoming pointers.`))
            }
        })
        // console.debug(`GraphEdges validation took ${performance.now() - now} ms.`)
    }

    #collectSameBox<T>(set: SortedSet<Address, T>, id: UUID.Bytes, map: Func<T, UUID.Bytes>): ReadonlyArray<T> {
        const range = Address.boxRange(set, id, map)
        return isDefined(range) ? set.values().slice(range[0], range[1]) : Arrays.empty()
    }

    #removeSameBox<T>(set: SortedSet<Address, T>, id: UUID.Bytes, map: Func<T, UUID.Bytes>): void {
        const range = Address.boxRange(set, id, map)
        if (isDefined(range)) {set.removeRange(range[0], range[1])}
    }
}