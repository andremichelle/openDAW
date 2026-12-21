import {Box, PointerField} from "@opendaw/lib-box"
import {isNull, Nullable} from "@opendaw/lib-std"
import {SideChainSource} from "../../Api"
import {Context} from "../Context"
import {Facades} from "../Facades"

export namespace SideChains {
    export const read = (context: Context, pointer: PointerField): Nullable<SideChainSource> =>
        pointer.targetVertex.mapOr(vertex => Facades.forVertex(context, vertex) as SideChainSource, null)

    export const write = (context: Context, owner: Box, pointer: PointerField, source: Nullable<SideChainSource>): void =>
        context.edit(() => {
            if (isNull(source)) {
                pointer.defer()
                return
            }
            const box = Facades.boxOf(source)
            if (Facades.isCompositeBox(box) && Facades.isNestedIn(owner, box)) {
                pointer.refer(Facades.compositeInputField(box))
            } else {
                pointer.refer(box)
            }
        })
}
