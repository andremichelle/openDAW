import {Client, int, isNull, Option, Terminable} from "@opendaw/lib-std"
import {DeviceHost} from "@opendaw/studio-adapters"
import {EffectChains, Project} from "@opendaw/studio-core"
import {DragAndDrop} from "@/ui/DragAndDrop"
import {AnyDragData} from "@/ui/AnyDragData"
import {EffectDrop} from "@/ui/devices/EffectDrop"
import {CompositeRows} from "@/ui/devices/CompositeRows"

// Drag and drop on a device line: an effect dropped on the line goes in at the marker of its own chain
export namespace DeviceLineDnD {
    export type Kind = "midi" | "audio"

    type Accepted = { kind: Kind, effect: EffectDrop.Data }

    type Construct = {
        element: HTMLElement
        project: Project
        host: DeviceHost
    }

    // a row around a line leaves the effects to it
    export const over = (event: DragEvent, line: HTMLElement): boolean =>
        event.target instanceof Node && line.contains(event.target)

    const iconsOf = (element: HTMLElement, kind: Kind): ReadonlyArray<Element> =>
        Array.from(element.querySelectorAll(`[data-chain="${kind}"]`))

    // a pointer left of a kind's icons lands at its first position, right of them at its end
    export const indexAt = (event: Client, element: HTMLElement, kind: Kind): int => {
        const icons = iconsOf(element, kind)
        const index = icons.findIndex(icon => {
            const rect = icon.getBoundingClientRect()
            return event.clientX < (rect.left + rect.right) / 2
        })
        return index === -1 ? icons.length : index
    }

    export const clear = (element: HTMLElement): void => {
        element.querySelectorAll(".insert-before, .insert-after").forEach(icon => {
            icon.classList.remove("insert-before", "insert-after")
        })
        element.classList.remove("insert-into")
    }

    // an empty chain marks its place next to the other icons: MIDI before them, audio after them
    export const mark = (element: HTMLElement, kind: Kind, index: int): void => {
        clear(element)
        const icons = iconsOf(element, kind)
        const all = Array.from(element.querySelectorAll("[data-line-icon]"))
        if (index < icons.length) {
            icons[index].classList.add("insert-before")
        } else if (icons.length > 0) {
            icons[icons.length - 1].classList.add("insert-after")
        } else if (all.length === 0) {
            element.classList.add("insert-into")
        } else if (kind === "midi") {
            all[0].classList.add("insert-before")
        } else {
            all[all.length - 1].classList.add("insert-after")
        }
    }

    export const install = ({element, project, host}: Construct): Terminable => {
        // a layer takes MIDI effects only while it holds an instrument, so the kinds are read per drag
        const resolve = (data: AnyDragData): Option<Accepted> => {
            for (const kind of (["midi", "audio"] as const).filter(kind => DeviceHost.takesEffect(host, kind))) {
                const found = EffectDrop.asEffect(data, kind)
                if (found.isEmpty()) {continue}
                const effect = found.unwrap("effect")
                const boxes = isNull(effect.uuids) ? [] : CompositeRows.resolveEffectBoxes(project, effect.uuids, effect.type)
                return EffectChains.wouldCycle(DeviceHost.chainFieldOf(host, kind).unwrap("chain field"), boxes)
                    ? Option.None : Option.wrap({kind, effect})
            }
            return Option.None
        }
        return DragAndDrop.installTarget(element, {
            drag: (event: DragEvent, data: AnyDragData): boolean => {
                return resolve(data).match({
                    none: () => {
                        clear(element)
                        return false
                    },
                    some: ({kind}) => {
                        mark(element, kind, indexAt(event, element, kind))
                        return true
                    }
                })
            },
            drop: (event: DragEvent, data: AnyDragData): void => {
                clear(element)
                resolve(data).ifSome(({kind, effect}) => DeviceHost.chainFieldOf(host, kind).ifSome(field =>
                    EffectDrop.apply(project, effect, field, indexAt(event, element, kind), DragAndDrop.isCopy(event, data))))
            },
            enter: () => {},
            leave: () => clear(element)
        })
    }
}
