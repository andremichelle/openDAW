import {int, isDefined, Nullable, Optional, Subscription, UUID} from "@opendaw/lib-std"
import {Box} from "@opendaw/lib-box"
import {EffectBox, EffectFactories, EffectFactory, Project} from "@opendaw/studio-core"
import {AudioCompositeAdapter, AudioEffectCompositeCellBoxAdapter} from "@opendaw/studio-adapters"
import {AudioEffectCompositeCellBox} from "@opendaw/studio-boxes"
import {DragAndDrop} from "@/ui/DragAndDrop"
import {AnyDragData} from "@/ui/AnyDragData"
import {CompositeRows} from "@/ui/devices/CompositeRows"
import {CompositeEntryList} from "@/ui/devices/CompositeEntryList"
import {PluginActions} from "@/ui/plugins/PluginActions"
import {DeviceLineDnD} from "@/ui/devices/DeviceLineDnD"

// a composite's rows: a split row takes effects beside its line, the list's gaps make and move branches
export namespace AudioCompositeEntryDnD {
    type HandleConstruct = {
        handle: HTMLElement
        classReceiver: HTMLElement
        composite: AudioCompositeAdapter
        uuid: UUID.Bytes
        getIndex: () => int
    }

    // The reorder DRAG SOURCE (the branch label): a handle, so the row's knobs keep their own pointer dragging.
    export const installHandle = ({handle, classReceiver, composite, uuid, getIndex}: HandleConstruct): Subscription =>
        DragAndDrop.installSource(handle, () => ({
            type: "composite-entry",
            uuid: UUID.toString(uuid),
            index: getIndex(),
            composite: UUID.toString(composite.uuid)
        } satisfies AnyDragData), classReceiver)

    type TargetConstruct = {
        element: HTMLElement
        project: Project
        composite: AudioCompositeAdapter
        entry: AudioEffectCompositeCellBoxAdapter
        line: HTMLElement
    }

    // a split's fixed branch takes an effect dropped beside its line at the end of its chain
    export const installFixedTarget = ({element, project, composite, entry, line}: TargetConstruct): Subscription =>
        DragAndDrop.installTarget(element, {
            drag: (event: DragEvent, data: AnyDragData): boolean => {
                const takes = !DeviceLineDnD.over(event, line) && acceptsEffect(project, composite, data)
                CompositeRows.mark(element, takes ? "drop-target" : null)
                return takes
            },
            drop: (event: DragEvent, data: AnyDragData): void => {
                CompositeRows.mark(element, null)
                const field = entry.box.audioEffects
                const insertIndex = field.pointerHub.incoming().length
                if (isNewAudioEffect(data)) {
                    const factory = EffectFactories.MergedNamed[data.device]
                    if (isDefined(factory)) {
                        PluginActions.after([factory.boxName], () =>
                            project.editing.modify(() => project.api.insertEffect(field, factory, insertIndex)))
                    }
                } else if (isExistingAudioEffect(data)) {
                    const boxes = CompositeRows.resolveEffectBoxes(project, data.uuids, "audio-effect")
                    project.editing.modify(() => DragAndDrop.isCopy(event, data)
                        ? project.api.copyEffects(field, boxes, insertIndex)
                        : project.api.moveEffects(field, boxes, insertIndex))
                }
            },
            enter: () => {},
            leave: () => CompositeRows.mark(element, null)
        })

    // between the branches of a free composite: an effect makes a new branch, a dragged label moves its branch
    export const gaps = (project: Project, composite: AudioCompositeAdapter): CompositeEntryList.Gaps => ({
        accepts: data => (data.type === "composite-entry" && data.composite === UUID.toString(composite.uuid))
            || acceptsEffect(project, composite, data),
        claimed: () => false,
        idle: (data, index) => data.type === "composite-entry" && (index === data.index || index === data.index + 1),
        drop: (event, data, index) => {
            if (data.type === "composite-entry") {
                reorder(project, composite, data.index, index > data.index ? index - 1 : index)
            } else if (isNewAudioEffect(data)) {
                const factory = EffectFactories.MergedNamed[data.device]
                if (isDefined(factory)) {insertBranch(project, composite, index, factory)}
            } else if (isExistingAudioEffect(data)) {
                moveToNewBranch(project, composite, index,
                    CompositeRows.resolveEffectBoxes(project, data.uuids, "audio-effect"), DragAndDrop.isCopy(event, data))
            }
        }
    })

    const acceptsEffect = (project: Project, composite: AudioCompositeAdapter, data: AnyDragData): boolean =>
        isNewAudioEffect(data) || acceptsExistingEffect(project, composite, data)

    // Create a new branch at `atIndex` holding just `factory`, shifting the branches at or after it down by one.
    export const insertBranch = (project: Project, composite: AudioCompositeAdapter,
                                 atIndex: int, factory: EffectFactory): void => PluginActions.after([factory.boxName], () => {
        project.editing.modify(() => {
            composite.entries.adapters()
                .filter(other => other.indexField.getValue() >= atIndex)
                .forEach(other => other.indexField.setValue(other.indexField.getValue() + 1))
            const cell = AudioEffectCompositeCellBox.create(project.boxGraph, UUID.generate(), box => {
                box.composite.refer(composite.box.entries)
                box.index.setValue(atIndex)
            })
            project.api.insertEffect(cell.audioEffects, factory, 0)
        })
    })

    const isNewAudioEffect = (data: AnyDragData): data is Extract<AnyDragData, { type: "audio-effect" }> & { uuids: null } =>
        data.type === "audio-effect" && data.uuids === null

    // An EXISTING audio effect (or several) being dragged out of a chain to be MOVED, as opposed to a new one
    // created from the browser (`uuids === null`).
    type ExistingAudioEffectDrag = { type: "audio-effect", uuids: ReadonlyArray<UUID.String>, instrument: Nullable<UUID.String> }
    const isExistingAudioEffect = (data: AnyDragData): data is ExistingAudioEffectDrag =>
        data.type === "audio-effect" && data.uuids !== null

    // Walk up from a box through its host chain (an effect's `host`, a composite entry's `composite`) to its
    // owner. Stops at the audio unit (which has no such pointer).
    const ancestorOf = (box: Box): Optional<Box> => {
        if (box instanceof AudioEffectCompositeCellBox) {
            return box.composite.targetVertex.unwrapOrNull()?.box
        }
        if (box.tags.deviceType === "audio-effect" || box.tags.deviceType === "midi-effect") {
            return (box as EffectBox).host.targetVertex.unwrapOrNull()?.box
        }
        return undefined
    }

    // Dropping a box into a branch of a composite that lives inside that box's OWN subtree would be a cycle
    // (e.g. dragging a composite into one of its own branches). Reject it by walking the target composite's
    // ancestry and looking for any dragged box.
    const wouldCycle = (draggedUuids: ReadonlySet<UUID.String>, composite: AudioCompositeAdapter): boolean => {
        let current: Optional<Box> = composite.box
        while (isDefined(current)) {
            if (draggedUuids.has(UUID.toString(current.address.uuid))) {return true}
            current = ancestorOf(current)
        }
        return false
    }

    const acceptsExistingEffect = (project: Project, composite: AudioCompositeAdapter, data: AnyDragData): boolean =>
        isExistingAudioEffect(data)
        && CompositeRows.resolveEffectBoxes(project, data.uuids, "audio-effect").length > 0
        && !wouldCycle(new Set(data.uuids), composite)

    // Move existing effect boxes into a NEW branch created at `atIndex`, shifting the branches at or after it down.
    const moveToNewBranch = (project: Project, composite: AudioCompositeAdapter,
                             atIndex: int, boxes: ReadonlyArray<EffectBox>, copy: boolean = false): void => {
        project.editing.modify(() => {
            composite.entries.adapters()
                .filter(other => other.indexField.getValue() >= atIndex)
                .forEach(other => other.indexField.setValue(other.indexField.getValue() + 1))
            const cell = AudioEffectCompositeCellBox.create(project.boxGraph, UUID.generate(), box => {
                box.composite.refer(composite.box.entries)
                box.index.setValue(atIndex)
            })
            if (copy) {
                project.api.copyEffects(cell.audioEffects, boxes, 0)
            } else {
                project.api.moveEffects(cell.audioEffects, boxes, 0)
            }
        })
    }

    const reorder = (project: Project, composite: AudioCompositeAdapter, fromIndex: int, toIndex: int): void => {
        const ordered = composite.entries.adapters()
            .toSorted((left, right) => left.indexField.getValue() - right.indexField.getValue())
        const from = ordered.findIndex(entry => entry.indexField.getValue() === fromIndex)
        const to = ordered.findIndex(entry => entry.indexField.getValue() === toIndex)
        if (from < 0 || to < 0 || from === to) {return}
        const moved = ordered[from]
        ordered.splice(from, 1)
        ordered.splice(to, 0, moved)
        project.editing.modify(() => ordered.forEach((entry, index) => entry.indexField.setValue(index)))
    }
}
