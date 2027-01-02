import {isDefined, isInstanceOf, Option, Predicate, Terminable} from "@opendaw/lib-std"
import {CompositeCell, DeviceHost} from "@opendaw/studio-adapters"
import {Project} from "@opendaw/studio-core"
import {DragAndDrop} from "@/ui/DragAndDrop"
import {AnyDragData} from "@/ui/AnyDragData"
import {InsertMarker} from "@/ui/components/InsertMarker"
import {EffectDrop} from "@/ui/devices/EffectDrop"
import {SlotDragAndDrop} from "@/ui/devices/instruments/PlayfieldDeviceEditor/SlotDragAndDrop"

export namespace CompositeOverviewDragAndDrop {
    export const install = (project: Project,
                            cell: CompositeCell,
                            target: HTMLElement,
                            midiContainer: HTMLElement,
                            audioContainer: HTMLElement,
                            isInNestedLayer: Predicate<Element>): Terminable => {
        const insertMarker: HTMLElement = InsertMarker()
        const removeMarker = (): void => {if (insertMarker.isConnected) {insertMarker.remove()}}
        const effectOf = (dragData: AnyDragData): Option<EffectDrop.Data> =>
            EffectDrop.asEffect(dragData, dragData.type === "midi-effect" ? "midi" : "audio")
        const isNestedTarget = (event: DragEvent): boolean => SlotDragAndDrop.claims(event)
            || (isInstanceOf(event.target, Element)
                && (isInNestedLayer(event.target) || isDefined(event.target.closest("[data-composite-drop]"))))
        const containerOf = (accepts: "audio" | "midi"): HTMLElement => accepts === "audio" ? audioContainer : midiContainer
        return DragAndDrop.installTarget(target, {
            drag: (event: DragEvent, dragData: AnyDragData): boolean => {
                if (isNestedTarget(event)) {
                    removeMarker()
                    return false
                }
                return effectOf(dragData).match({
                    none: () => false,
                    some: effect => {
                        const accepts = effect.type === "audio-effect" ? "audio" : "midi"
                        if (!DeviceHost.takesEffect(cell, accepts)) {return false}
                        const container = containerOf(accepts)
                        const [_index, successor] = DragAndDrop.findInsertLocation(event, container)
                        container.insertBefore(insertMarker, successor)
                        return true
                    }
                })
            },
            drop: (event: DragEvent, dragData: AnyDragData): void => {
                removeMarker()
                effectOf(dragData).ifSome(effect => {
                    const accepts = effect.type === "audio-effect" ? "audio" : "midi"
                    if (!DeviceHost.takesEffect(cell, accepts)) {return}
                    DeviceHost.chainFieldOf(cell, accepts).ifSome(field => {
                        const [index] = DragAndDrop.findInsertLocation(event, containerOf(accepts))
                        EffectDrop.apply(project, effect, field, index, DragAndDrop.isCopy(event, dragData))
                    })
                })
            },
            enter: () => {},
            leave: removeMarker
        })
    }
}
