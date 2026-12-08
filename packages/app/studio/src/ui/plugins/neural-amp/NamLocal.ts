import {Files} from "@opendaw/lib-dom"
import {Editing, Errors, UUID} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {NeuralAmpModelBox} from "@opendaw/studio-boxes"
import {BoxGraph, PointerField} from "@opendaw/lib-box"

export namespace NamLocal {
    export const browse = (boxGraph: BoxGraph, editing: Editing, pointer: PointerField) => async () => {
        const opened = await Promises.tryCatch(Files.open({
            types: [{description: "NAM Model", accept: {"application/json": [".nam"]}}],
            multiple: false
        }))
        if (opened.status === "rejected") {
            if (Errors.isAbort(opened.error)) {return}
            throw opened.error
        }
        if (opened.value.length === 0) {return}
        const file = opened.value[0]
        const text = await file.text()
        const uuid = await UUID.sha256(new TextEncoder().encode(text).buffer)
        editing.modify(() => {
            const oldTarget = pointer.targetVertex
            const modelBox = boxGraph.findBox<NeuralAmpModelBox>(uuid).unwrapOrElse(() =>
                NeuralAmpModelBox.create(boxGraph, uuid, box => {
                    box.label.setValue(file.name.replace(/\.nam$/i, ""))
                    box.model.setValue(text)
                }))
            pointer.refer(modelBox)
            if (oldTarget.nonEmpty()) {
                const oldVertex = oldTarget.unwrap()
                if (oldVertex !== modelBox && oldVertex.pointerHub.isEmpty()) {
                    oldVertex.box.unstage()
                }
            }
        })
    }
}
