import {isDefined, Nullable, Option, Procedure, Terminable, unitValue} from "@opendaw/lib-std"
import {Html} from "@opendaw/lib-dom"
import {AudioFileBox} from "@opendaw/studio-boxes"

export namespace AudioRegionDrop {
    export type Clip = Readonly<{ file: AudioFileBox, start: unitValue, end: unitValue }>

    const targets = new Map<Element, Procedure<Clip>>()
    let hoverClass: Nullable<string> = null

    const hoverClassName = (): string => {
        if (!isDefined(hoverClass)) {
            hoverClass = Html.adoptStyleSheet(`component {
                outline: solid rgba(255, 255, 255, 0.6) 1px !important;
                outline-offset: 1px;
                background-color: rgba(255, 255, 255, 0.05);
            }`, "AudioRegionDropHover")
        }
        return hoverClass
    }

    export interface Hover {
        readonly element: Element
        readonly drop: Procedure<Clip>
    }

    // an element that takes the audio of a timeline region dropped onto it
    export const install = (element: Element, drop: Procedure<Clip>): Terminable => {
        targets.set(element, drop)
        return Terminable.create(() => {
            if (targets.get(element) === drop) {targets.delete(element)}
            element.classList.remove(hoverClassName())
        })
    }

    export const find = (owner: Document, clientX: number, clientY: number): Option<Hover> => {
        let element: Nullable<Element> = owner.elementFromPoint(clientX, clientY)
        while (isDefined(element)) {
            const drop = targets.get(element)
            if (isDefined(drop)) {return Option.wrap({element, drop})}
            element = element.parentElement
        }
        return Option.None
    }

    export const highlight = (element: Element, value: boolean): void => {
        element.classList.toggle(hoverClassName(), value)
    }
}
