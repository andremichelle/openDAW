import {Client, isDefined, Nullable, Option, Terminable, unitValue} from "@opendaw/lib-std"
import {AudioFileBox} from "@opendaw/studio-boxes"

export namespace AudioRegionDrop {
    export type Clip = Readonly<{ file: AudioFileBox, start: unitValue, end: unitValue }>
    export type Receiver = (clip: Clip, at: Client) => void

    export interface Hover {
        readonly highlight: Element
        readonly drop: Receiver
    }

    const targets = new Map<Element, Hover>()

    // an element that takes the audio of a timeline region dropped onto it
    export const install = (element: Element, drop: Receiver, highlight: Element = element): Terminable => {
        const hover: Hover = {highlight, drop}
        targets.set(element, hover)
        return Terminable.create(() => {
            if (targets.get(element) === hover) {targets.delete(element)}
            highlight.classList.remove("accept")
        })
    }

    export const find = (owner: Document, {clientX, clientY}: Client): Option<Hover> => {
        let element: Nullable<Element> = owner.elementFromPoint(clientX, clientY)
        while (isDefined(element)) {
            const hover = targets.get(element)
            if (isDefined(hover)) {return Option.wrap(hover)}
            element = element.parentElement
        }
        return Option.None
    }

    // plugin editors locate a drop by a drag event and its target, a region drag has only a pointer
    export const eventAt = (target: HTMLElement, {clientX, clientY}: Client): DragEvent => {
        const event = new DragEvent("region-drop", {clientX, clientY, bubbles: true})
        const hit = target.ownerDocument.elementFromPoint(clientX, clientY)
        const receiver = isDefined(hit) && target.contains(hit) ? hit : target
        receiver.dispatchEvent(event)
        return event
    }
}
