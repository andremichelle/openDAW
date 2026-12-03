import {int, isDefined, Optional, Provider, Subscription, UUID} from "@opendaw/lib-std"
import {EffectFactories, Project} from "@opendaw/studio-core"
import {
    DeviceHost, InstrumentCompositeBoxAdapter, InstrumentCompositeCellBoxAdapter, InstrumentFactories, InstrumentFactory
} from "@opendaw/studio-adapters"
import {DragAndDrop} from "@/ui/DragAndDrop"
import {AnyDragData} from "@/ui/AnyDragData"
import {CompositeRows} from "@/ui/devices/CompositeRows"
import {CompositeEntryList} from "@/ui/devices/CompositeEntryList"
import {PluginActions} from "@/ui/devices/PluginActions"
import {DeviceLineDnD} from "@/ui/devices/DeviceLineDnD"

export namespace InstrumentCompositeLayerDnD {
    type HandleConstruct = {
        handle: HTMLElement
        classReceiver: HTMLElement
        composite: InstrumentCompositeBoxAdapter
        uuid: UUID.Bytes
        getIndex: Provider<int>
    }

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
        layer: InstrumentCompositeCellBoxAdapter
        line: HTMLElement
    }

    // an instrument dropped on a layer's middle replaces it, an effect beside the line joins its chain
    export const installTarget = ({element, project, layer, line}: TargetConstruct): Subscription =>
        DragAndDrop.installTarget(element, {
            drag: (event: DragEvent, data: AnyDragData): boolean => {
                const takes = (isDefined(layerFactoryOf(data)) && CompositeRows.zoneOf(event, element) === "onto")
                    || (acceptsEffect(project, layer, data) && !DeviceLineDnD.over(event, line))
                CompositeRows.mark(element, takes ? "drop-target" : null)
                return takes
            },
            drop: (event: DragEvent, data: AnyDragData): void => {
                CompositeRows.mark(element, null)
                const {editing, api} = project
                const factory = layerFactoryOf(data)
                if (isDefined(factory)) {
                    editing.modify(() => api.setLayerInstrument(layer.box, factory))
                    return
                }
                if (data.type !== "audio-effect" && data.type !== "midi-effect") {return}
                const field = DeviceHost.chainFieldOf(layer, data.type === "audio-effect" ? "audio" : "midi").unwrap("layer chain")
                const insertIndex = field.pointerHub.incoming().length
                if (data.uuids === null) {
                    const effectFactory = EffectFactories.MergedNamed[data.device]
                    if (isDefined(effectFactory)) {
                        PluginActions.after([effectFactory.boxName], () =>
                            editing.modify(() => api.insertEffect(field, effectFactory, insertIndex)))
                    }
                } else {
                    const boxes = CompositeRows.resolveEffectBoxes(project, data.uuids, data.type)
                    editing.modify(() => DragAndDrop.isCopy(event, data)
                        ? api.copyEffects(field, boxes, insertIndex)
                        : api.moveEffects(field, boxes, insertIndex))
                }
            },
            enter: () => {},
            leave: () => CompositeRows.mark(element, null)
        })

    // between the layers: an instrument makes a new layer, a dragged number moves its layer
    export const gaps = (project: Project, composite: InstrumentCompositeBoxAdapter): CompositeEntryList.Gaps => ({
        accepts: data => (data.type === "composite-entry" && data.composite === UUID.toString(composite.uuid))
            || isDefined(layerFactoryOf(data)),
        claimed: (event, data, row) =>
            isDefined(layerFactoryOf(data)) && isDefined(row) && CompositeRows.zoneOf(event, row) === "onto",
        idle: (data, index) => data.type === "composite-entry" && (index === data.index || index === data.index + 1),
        drop: (_event, data, index) => {
            const {editing, api} = project
            if (data.type === "composite-entry") {
                editing.modify(() => api.moveCompositeLayer(composite.box, data.index, index > data.index ? index - 1 : index))
                return
            }
            const factory = layerFactoryOf(data)
            if (isDefined(factory)) {editing.modify(() => api.createCompositeLayer(composite.box, factory, undefined, index))}
        }
    })

    const layerFactoryOf = (data: AnyDragData): Optional<InstrumentFactory> => {
        if (data.type !== "instrument" || !isDefined(data.device)) {return undefined}
        const factory: Optional<InstrumentFactory> = InstrumentFactories.Named[data.device]
        return isDefined(factory) && InstrumentFactories.isLayerInstrument(factory) ? factory : undefined
    }

    // no cycle guard: an effect hosts effects only, it can never contain the layer
    const acceptsEffect = (project: Project, layer: InstrumentCompositeCellBoxAdapter, data: AnyDragData): boolean => {
        if (data.type !== "audio-effect" && data.type !== "midi-effect") {return false}
        if (!DeviceHost.takesEffect(layer, data.type === "audio-effect" ? "audio" : "midi")) {return false}
        return !isDefined(data.uuids) || CompositeRows.resolveEffectBoxes(project, data.uuids, data.type).length > 0
    }
}
