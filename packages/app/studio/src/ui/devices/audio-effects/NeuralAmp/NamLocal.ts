import {Files} from "@opendaw/lib-dom"
import {Editing, UUID} from "@opendaw/lib-std"
import {NeuralAmpModelBox} from "@opendaw/studio-boxes"
import {BoxGraph, PointerField} from "@opendaw/lib-box"

export namespace NamLocal {
    export const browse = (boxGraph: BoxGraph, editing: Editing, pointer: PointerField) => async () => {
        try {
            const files = await Files.open({
                types: [{description: "NAM Model", accept: {"application/json": [".nam"]}}],
                multiple: false
            })
            if (files.length > 0) {
                const file = files[0]
                const text = await file.text()
                const jsonBuffer = new TextEncoder().encode(text)
                const uuid = await UUID.sha256(jsonBuffer.buffer as ArrayBuffer)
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
        } catch (error) {
            if (error instanceof DOMException && error.name === "AbortError") {return}
            console.error("Failed to load NAM model:", error)
        }
    }
}