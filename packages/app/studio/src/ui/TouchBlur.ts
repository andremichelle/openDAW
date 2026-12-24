import {isNotNull, isNull, Terminable} from "@opendaw/lib-std"
import {Events, Html} from "@opendaw/lib-dom"

// A mouse press next to a text field takes its focus, a finger or pen on iPadOS does not: the field stays open.
export namespace TouchBlur {
    export const install = (owner: WindowProxy): Terminable =>
        Events.subscribe(owner, "pointerdown", ({pointerType, target}: PointerEvent) => {
            if (pointerType === "mouse" || !(target instanceof Element)) {return}
            const active = owner.document.activeElement
            if (isNull(active) || !Events.isTextInput(active) || active.contains(target)) {return}
            // the code editor listens through a hidden text field
            const editor = active.closest(".monaco-editor")
            if (isNotNull(editor) && editor.contains(target)) {return}
            Html.unfocus(owner)
        }, {capture: true})
}
