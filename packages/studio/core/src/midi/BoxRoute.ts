import {int, isDefined, Option} from "@opendaw/lib-std"
import {Box, Int32Field, PointerField} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {AudioUnitBox, PlayfieldDeviceBox, PlayfieldSampleBox} from "@opendaw/studio-boxes"

/**
 * The way from an audio unit (or a box of the project as a whole) down to a box, without project specific ids.
 * Every nested box (effect, layer, drum pad, send, modulation, ...) points to a field of its parent.
 */
export namespace BoxRoute {
    export type Step = {
        keys: ReadonlyArray<int> // the field of the parent the box is attached to
        box: string
        id: int // tells siblings apart: the note of a drum pad, otherwise the position among them
    }

    // pointer types a box uses to attach itself to its parent
    const Owners: ReadonlySet<unknown> = new Set<Pointers>([
        Pointers.AudioEffectHost, Pointers.MIDIEffectHost, Pointers.InstrumentHost,
        Pointers.AudioEffectCompositeCell, Pointers.InstrumentCompositeCell, Pointers.Sample, Pointers.AuxSend,
        Pointers.Parameter, Pointers.Modulation, Pointers.ModulatorCollection, Pointers.GrooveCollection,
        Pointers.SamplerZone, Pointers.SamplerGroup, Pointers.SamplerModulation, Pointers.EuclidLane
    ])

    const numberOf = (box: Box, name: string): int => {
        const field = box.record()[name]
        return isDefined(field) ? (field as Int32Field).getValue() : 0
    }

    const ownerOf = (box: Box): Option<PointerField> => Option.wrap(box.outgoingEdges()
        .map(([pointer]) => pointer)
        .find(pointer => Owners.has(pointer.pointerType) && pointer.targetVertex.nonEmpty()))

    const sortByIndex = (boxes: ReadonlyArray<Box>): ReadonlyArray<Box> =>
        [...boxes].sort((a, b) => numberOf(a, "index") - numberOf(b, "index"))

    const childrenOf = (parent: Box, keys: ReadonlyArray<int>): ReadonlyArray<Box> => {
        const vertex = keys.length === 0 ? Option.wrap(parent) : parent.searchVertex(new Int16Array(keys))
        return vertex.mapOr(target => sortByIndex(target.pointerHub.incoming()
            .filter(pointer => Owners.has(pointer.pointerType))
            .map(pointer => pointer.box)), [])
    }

    const idOf = (parent: Box, box: Box, siblings: ReadonlyArray<Box>): int => {
        if (box instanceof PlayfieldSampleBox) {return box.index.getValue()}
        if (parent instanceof PlayfieldDeviceBox) {return numberOf(box, "key")}
        return siblings.indexOf(box)
    }

    /** Boxes without a parent, like grooves, are told apart by their type and order */
    const topLevel = (box: Box): ReadonlyArray<Box> =>
        sortByIndex(box.graph.boxes().filter(other => other.name === box.name))

    /** The route to the box, starting at an audio unit or else at a box of the project */
    export const of = (box: Box): { unit: Option<AudioUnitBox>, root: Option<Step>, steps: ReadonlyArray<Step> } => {
        const steps: Array<Step> = []
        const visited = new Set<Box>()
        let current = box
        while (!(current instanceof AudioUnitBox) && !visited.has(current)) {
            visited.add(current)
            const owner = ownerOf(current)
            if (owner.isEmpty()) {break}
            const vertex = owner.unwrap().targetVertex.unwrap()
            const keys = Array.from(vertex.address.fieldKeys)
            steps.unshift({keys, box: current.name, id: idOf(vertex.box, current, childrenOf(vertex.box, keys))})
            current = vertex.box
        }
        return current instanceof AudioUnitBox
            ? {unit: Option.wrap(current), root: Option.None, steps}
            : {
                unit: Option.None,
                root: Option.wrap({keys: [], box: current.name, id: topLevel(current).indexOf(current)}),
                steps
            }
    }

    export const follow = (start: Box, steps: ReadonlyArray<Step>): Option<Box> => {
        let current = start
        for (const step of steps) {
            const siblings = childrenOf(current, step.keys)
            const parent = current
            const next = siblings.find(box => box.name === step.box && idOf(parent, box, siblings) === step.id)
            if (!isDefined(next)) {return Option.None}
            current = next
        }
        return Option.wrap(current)
    }

    export const followFromProject = (boxes: ReadonlyArray<Box>, root: Step,
                                      steps: ReadonlyArray<Step>): Option<Box> => {
        const start = sortByIndex(boxes.filter(box => box.name === root.box)).at(root.id)
        return isDefined(start) ? follow(start, steps) : Option.None
    }
}
