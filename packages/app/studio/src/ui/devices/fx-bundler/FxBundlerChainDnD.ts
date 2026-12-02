import {int, isNull, Terminable, UUID} from "@opendaw/lib-std"
import {DeviceHost} from "@opendaw/studio-adapters"
import {EffectChains, Project} from "@opendaw/studio-core"
import {DragAndDrop} from "@/ui/DragAndDrop"
import {AnyDragData} from "@/ui/AnyDragData"
import {EffectDrop} from "@/ui/devices/EffectDrop"

// Drag and drop on a bundler's chain icons: drag an icon to reorder or to move it into another chain, drop a
// device from the browser or another chain to insert it at that position.
export namespace FxBundlerChainDnD {
    type Construct = {
        element: HTMLElement
        project: Project
        host: DeviceHost
        accepts: "audio" | "midi"
    }

    // the index an icon drop lands on, the icons may wrap into several rows
    const indexAt = (event: DragEvent, element: HTMLElement): int => {
        const icons = Array.from(element.querySelectorAll("[data-drag]"))
        const index = icons.findIndex(icon => {
            const rect = icon.getBoundingClientRect()
            return event.clientY < rect.top || (event.clientY < rect.bottom && event.clientX < (rect.left + rect.right) / 2)
        })
        return index === -1 ? icons.length : index
    }

    const mark = (element: HTMLElement, index: int): void => {
        const icons = Array.from(element.querySelectorAll("[data-drag]"))
        icons.forEach((icon, position) => {
            icon.classList.toggle("insert-before", position === index)
            icon.classList.toggle("insert-after", index === icons.length && position === icons.length - 1)
        })
        element.classList.toggle("insert-into", icons.length === 0 && index >= 0)
    }

    export const install = ({element, project, host, accepts}: Construct): Terminable => {
        const field = DeviceHost.chainFieldOf(host, accepts).unwrap("chain field")
        const accept = (data: AnyDragData): boolean => EffectDrop.asEffect(data, accepts).mapOr(({uuids}) => isNull(uuids)
            || !EffectChains.wouldCycle(field, uuids.flatMap(uuid => project.boxGraph.findBox(UUID.parse(uuid)).match({
                none: () => [], some: box => [box]
            }))), false)
        return DragAndDrop.installTarget(element, {
            drag: (event: DragEvent, data: AnyDragData): boolean => {
                if (!accept(data)) {
                    mark(element, -1)
                    return false
                }
                mark(element, indexAt(event, element))
                return true
            },
            drop: (event: DragEvent, data: AnyDragData): void => {
                const index = indexAt(event, element)
                mark(element, -1)
                if (!accept(data)) {return}
                EffectDrop.asEffect(data, accepts).ifSome(effect =>
                    EffectDrop.apply(project, effect, field, index, DragAndDrop.isCopy(event, data)))
            },
            enter: () => {},
            leave: () => mark(element, -1)
        })
    }
}
