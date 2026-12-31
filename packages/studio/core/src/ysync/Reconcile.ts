import {Address, Box, BoxGraph, PointerField} from "@opendaw/lib-box"
import {UUID} from "@opendaw/lib-std"
import {
    AudioPitchStretchBox, AudioSignalsmithBox, AudioTimeStretchBox, AudioUnitBox, ValueEventBox, ValueEventCollectionBox,
    WarpMarkerBox
} from "@opendaw/studio-boxes"
import {AudioUnitType} from "@opendaw/studio-enums"
import {AudioUnitCapture} from "../project/AudioUnitCapture"

// Deterministic, constraint-aware reconciliation of a box graph.
//
// Yjs converges every client on the SAME document but has no notion of the box graph's referential
// invariants (a pointer must resolve, an exclusive target accepts at most one incoming pointer, ...). So a
// merged document can encode a state that is illegal for the graph. Applied naively, endTransaction throws
// and YSync reverts locally — and because each client reverts to a DIFFERENT local state, the peers fork.
//
// The cure is not to teach Yjs the rules but to repair the illegal state with a function that is PURE in the
// converged document: every client, seeing the same document, runs the same repair and lands on the same
// graph. The only inputs allowed are data present on every client — box uuids and field addresses — never
// wall-clock time or message arrival order. Repairs run to a fixpoint (one repair can expose another).
//
// SCOPE: unresolvable pointers, unsatisfied mandatory pointers and targets, exclusive-target overflow (the case the
// collab tests show diverging), and duplicate value events.

const byAddress = (a: PointerField, b: PointerField): number => Address.Comparator(a.address, b.address)

// the graph accepts it, but the studio cannot load it
export const isInstrumentWithoutCapture = (box: Box): box is AudioUnitBox =>
    box instanceof AudioUnitBox && box.type.getValue() === AudioUnitType.Instrument && box.capture.isEmpty()

// Collapse a value-event collection onto its (position, index) uniqueness invariant: per position keep the
// earliest event at index 0 and the latest at index 1, deleting any in between. Two clients concurrently adding
// an event at the same position each pick index 0, so the merged document holds two events at (position, 0) —
// which the SortedSet comparator (ValueEventBoxAdapter.Comparator) rejects, but only lazily in asArray, so the
// merge commits and crashes later on selection. Sorting breaks an exact (position, index) tie by uuid so every
// client computes the identical repair; the semantic mirrors the load-time migrateValueEventCollection, so a
// collection healed here and one loaded fresh converge.
// two peers can each move a marker onto one position, keep the lowest uuid there (#642)
const reconcileWarpMarkers = (playMode: AudioPitchStretchBox | AudioTimeStretchBox | AudioSignalsmithBox): boolean => {
    const markers = playMode.warpMarkers.pointerHub.incoming()
        .map(pointer => pointer.box)
        .filter((box): box is WarpMarkerBox => box instanceof WarpMarkerBox)
        .sort((a, b) => UUID.Comparator(a.address.uuid, b.address.uuid))
    const positions = new Set<number>()
    const duplicates = markers.filter(marker => {
        const position = marker.position.getValue()
        if (positions.has(position)) {return true}
        positions.add(position)
        return false
    })
    duplicates.forEach(marker => marker.delete())
    return duplicates.length > 0
}

const reconcileValueEventCollection = (collectionBox: ValueEventCollectionBox): boolean => {
    const events = collectionBox.events.pointerHub.incoming()
        .map(pointer => pointer.box)
        .filter((box): box is ValueEventBox => box instanceof ValueEventBox)
        .sort((a, b) => {
            const positionDiff = a.position.getValue() - b.position.getValue()
            if (positionDiff !== 0) {return positionDiff}
            const indexDiff = a.index.getValue() - b.index.getValue()
            return indexDiff !== 0 ? indexDiff : UUID.Comparator(a.address.uuid, b.address.uuid)
        })
    let changed = false
    let groupStart = 0
    for (let cursor = 1; cursor <= events.length; cursor++) {
        if (cursor < events.length
            && events[cursor].position.getValue() === events[groupStart].position.getValue()) {continue}
        const group = events.slice(groupStart, cursor)
        const first = group[0]
        if (first.index.getValue() !== 0) {first.index.setValue(0); changed = true}
        if (group.length >= 2) {
            const last = group[group.length - 1]
            if (last.index.getValue() !== 1) {last.index.setValue(1); changed = true}
            for (let middle = 1; middle < group.length - 1; middle++) {group[middle].delete(); changed = true}
        }
        groupStart = cursor
    }
    return changed
}

/**
 * Repair every constraint violation reachable in `boxGraph`, in-place, deterministically. MUST be called
 * inside an open transaction (its edits become part of that transaction). Returns whether anything changed.
 */
export const deterministicReconcile = (boxGraph: BoxGraph): boolean => {
    let repairedAny = false
    let changed = true
    while (changed) {
        changed = false
        // --- Unresolvable pointer: the edge names a uuid the converged document no longer holds. Clearing it
        // IS the whole repair, and it clears every one at once, so the result does not depend on order. The
        // rule below then decides who cannot survive without a target. Same two steps the load path takes. ---
        if (boxGraph.clearUnresolvablePointers() > 0) {
            changed = true
            repairedAny = true
            continue
        }
        // --- Unsatisfied mandatory pointer: its owner cannot exist. Drop the lowest-addressed one; the
        // fixpoint loop picks up whatever that exposes. ---
        const unsatisfied = boxGraph.edges().unsatisfiedMandatoryPointers()
        if (unsatisfied.length > 0) {
            unsatisfied[0].box.delete()
            changed = true
            repairedAny = true
            continue
        }
        // --- A box that only exists through what points at it (or at one of its fields), and nothing does anymore. What
        // belongs to it goes along. ---
        const unwanted = boxGraph.edges().unsatisfiedMandatoryTargets()
        if (unwanted.length > 0) {
            unwanted[0].box.delete()
            changed = true
            repairedAny = true
            continue
        }
        // --- Exclusive box or field overflow: keep the lowest-addressed pointer, clear the rest. ---
        const overflowing = boxGraph.edges().overflowingExclusives()
        if (overflowing.length > 0) {
            const incoming = overflowing[0].pointerHub.incoming().slice().sort(byAddress)
            for (let index = 1; index < incoming.length; index++) {incoming[index].defer()}
            changed = true
            repairedAny = true
            continue
        }
        // Stable, client-independent iteration order: the graph keeps its boxes sorted by uuid.
        const boxes = boxGraph.boxes().slice()
        for (const box of boxes) {
            if (!box.isAttached()) {continue}
            // --- A merge can take an instrument's capture away: give it back, deterministically. ---
            if (isInstrumentWithoutCapture(box)) {
                if (!AudioUnitCapture.restore(boxGraph, box)) {box.delete()}
                changed = true
                repairedAny = true
                break // graph mutated: restart the scan from a fresh, ordered snapshot
            }
            // --- Duplicate warp markers: one marker per position on a play mode. ---
            if (box instanceof AudioPitchStretchBox || box instanceof AudioTimeStretchBox || box instanceof AudioSignalsmithBox) {
                if (reconcileWarpMarkers(box)) {
                    changed = true
                    repairedAny = true
                    break // graph mutated: restart the scan from a fresh, ordered snapshot
                }
            }
            // --- Duplicate value events: collapse the collection onto (position, index) uniqueness. ---
            if (box instanceof ValueEventCollectionBox) {
                if (reconcileValueEventCollection(box)) {
                    changed = true
                    repairedAny = true
                    break // graph mutated: restart the scan from a fresh, ordered snapshot
                }
            }
        }
    }
    return repairedAny
}
