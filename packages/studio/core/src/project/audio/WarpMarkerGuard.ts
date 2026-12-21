import {Option, Terminable, UUID} from "@opendaw/lib-std"
import {BoxGraph, NewUpdate, PointerUpdate, PrimitiveUpdate, Vertex} from "@opendaw/lib-box"
import {BoxIO, WarpMarkerBox} from "@opendaw/studio-boxes"

// Two warp markers on one play-mode at the same position break its sorted collection, but only on the next sort,
// far from the edit that made them. This rejects that edit instead: it rolls back whole and its stack names the cause.
export namespace WarpMarkerGuard {
    export const install = (boxGraph: BoxGraph<BoxIO.TypeMap>): Terminable => {
        const touched = UUID.newSet<UUID.Bytes>(uuid => uuid)
        const updates = boxGraph.subscribeToAllUpdatesImmediate({
            onUpdate: update => {
                if (update instanceof NewUpdate) {
                    if (update.name === WarpMarkerBox.ClassName) {touched.add(update.uuid)}
                } else if (update instanceof PrimitiveUpdate || update instanceof PointerUpdate) {
                    touched.add(update.address.uuid)
                }
            }
        })
        const validation = boxGraph.subscribeValidation(() => {
            const owners = new Map<string, Vertex>()
            touched.forEach(uuid => boxGraph.findBox(uuid).ifSome(box => {
                if (!(box instanceof WarpMarkerBox)) {return}
                box.owner.targetVertex.ifSome(owner => owners.set(owner.address.toString(), owner))
            }))
            for (const owner of owners.values()) {
                const positions = new Set<number>()
                for (const {box} of owner.pointerHub.incoming()) {
                    if (!(box instanceof WarpMarkerBox)) {continue}
                    const position = box.position.getValue()
                    if (positions.has(position)) {
                        return Option.wrap(new Error(`Warp markers at the same position ${position} on ${owner.address.toString()}`))
                    }
                    positions.add(position)
                }
            }
            return Option.None
        })
        const transactions = boxGraph.subscribeTransaction({
            onBeginTransaction: () => touched.clear(),
            onEndTransaction: () => touched.clear()
        })
        return Terminable.many(updates, validation, transactions)
    }
}
