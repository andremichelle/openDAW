import {PluginBindings, PluginResolver} from "@opendaw/studio-adapters"
import {ByteArrayInput, ByteArrayOutput, Option, Predicate, Procedure, UUID} from "@opendaw/lib-std"
import {Box, BoxGraph, GraphBytes, PointerField, SpecialDecoder} from "@opendaw/lib-box"
import {BoxIO} from "@opendaw/studio-boxes"
import {PluginLoader} from "./plugins/PluginLoader"

type UUIDMapper = { source: UUID.Bytes, target: UUID.Bytes }

// Pure box-graph serialize and remap helpers. Despite their former home in ClipboardUtils these
// touch no clipboard: serializeBoxes turns boxes into a buffer, deserializeBoxes reads a buffer back
// into a target graph regenerating UUIDs (except for "preserved" resource boxes) and rewiring pointers.
export namespace BoxGraphCopy {
    export const serializeBoxes = (boxes: ReadonlyArray<Box>,
                                   metadata: ArrayBufferLike = new ArrayBuffer(0)): ArrayBufferLike => {
        const uniqueBoxes = UUID.newSet<Box>(box => box.address.uuid)
        boxes.forEach(box => uniqueBoxes.add(box))
        const typeCounts = new Map<string, number>()
        uniqueBoxes.forEach(box => typeCounts.set(box.name, (typeCounts.get(box.name) ?? 0) + 1))
        const types = [...typeCounts.entries()].map(([type, count]) => `${type}: ${count}`).join(", ")
        const clipboardGraph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        clipboardGraph.beginTransaction()
        uniqueBoxes.forEach(sourceBox => {
            const input = new ByteArrayInput(sourceBox.toArrayBuffer())
            clipboardGraph.createBox(sourceBox.name as keyof BoxIO.TypeMap, sourceBox.address.uuid, box => box.read(input))
        })
        clipboardGraph.endTransaction()
        const graphData = clipboardGraph.toArrayBuffer()
        const output = ByteArrayOutput.create()
        output.writeInt(metadata.byteLength)
        output.writeBytes(new Int8Array(metadata))
        output.writeInt(graphData.byteLength)
        output.writeBytes(new Int8Array(graphData))
        const arrayBuffer = output.toArrayBuffer()
        console.debug(`Box graph copy (${arrayBuffer.byteLength >> 10}kB): ${types}`)
        return arrayBuffer
    }

    export type Options<T extends Box = Box> = {
        mapPointer: SpecialDecoder["map"]
        modifyBox?: Procedure<T>
        excludeBox?: Predicate<Box>
        keepUuid?: Predicate<Box>
    }

    const graphBytesOf = (data: ArrayBufferLike): ArrayBufferLike => {
        const input = new ByteArrayInput(data)
        input.skip(input.readInt())
        const graphDataLength = input.readInt()
        const graphData = new Int8Array(graphDataLength)
        input.readBytes(graphData)
        return graphData.buffer
    }

    // loads the plugin versions this session does not run yet (copied in another tab), none when all of them are here
    export const prepare = (data: ArrayBufferLike): Option<Promise<void>> => {
        const bytes = graphBytesOf(data)
        const names = Array.from(GraphBytes.names(bytes), name => PluginBindings.versioned(name))
        return PluginResolver.unknownTypes(names).length === 0 ? Option.None
            : Option.wrap(PluginResolver.resolve(bytes).then(() => PluginLoader.ensureForGraph(bytes)))
    }

    // for a paste that can wait, what does not load is pasted as unavailable
    export const whenPrepared = (data: ArrayBufferLike): Promise<void> => prepare(data).match({
        none: () => Promise.resolve(),
        some: loading => loading.catch(reason => console.warn("[Clipboard] a plugin could not be loaded", reason))
    })

    export const readGraph = (data: ArrayBufferLike): BoxGraph<BoxIO.TypeMap> => {
        const graph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        graph.fromArrayBuffer(PluginResolver.resolveOffline(graphBytesOf(data)), false)
        return graph
    }

    export const deserializeBoxes = <T extends Box = Box>(data: ArrayBufferLike,
                                                          targetGraph: BoxGraph,
                                                          options: Options<T>): ReadonlyArray<T> => {
        const clipboardGraph = readGraph(data)
        const skippedExternalUuids = UUID.newSet<UUID.Bytes>(uuid => uuid)
        clipboardGraph.boxes().forEach(box => {
            if (box.resource === "preserved" && targetGraph.findBox(box.address.uuid).nonEmpty()) {
                skippedExternalUuids.add(box.address.uuid)
            }
        })
        const shouldSkipBox = (box: Box): boolean => {
            if (options.excludeBox?.(box)) {return true}
            if (box.resource === "preserved" && skippedExternalUuids.hasKey(box.address.uuid)) {return true}
            for (const [, targetAddress] of box.outgoingEdges()) {
                if (skippedExternalUuids.hasKey(targetAddress.uuid) && !targetAddress.isBox()) {return true}
            }
            return false
        }
        const sourceBoxes = clipboardGraph.boxes().filter(box => !shouldSkipBox(box))
        const typeCounts = new Map<string, number>()
        sourceBoxes.forEach(box => typeCounts.set(box.name, (typeCounts.get(box.name) ?? 0) + 1))
        console.debug("Box graph paste:", [...typeCounts.entries()].map(([type, count]) => `${type}: ${count}`).join(", "))
        const uuidMap = UUID.newSet<UUIDMapper>(({source}) => source)
        sourceBoxes.forEach(box => {
            // Keeping the uuid keeps the identity: the next paste of the same buffer finds this box instead of
            // making a second one.
            const keepsIdentity = box.resource === "preserved" || options.keepUuid?.(box) === true
            uuidMap.add({source: box.address.uuid, target: keepsIdentity ? box.address.uuid : UUID.generate()})
        })
        skippedExternalUuids.forEach(uuid => uuidMap.add({source: uuid, target: uuid}))
        // A skipped identity box the target already holds is shared: pointers at it keep their address.
        clipboardGraph.boxes()
            .filter(box => options.keepUuid?.(box) === true && !uuidMap.hasKey(box.address.uuid)
                && targetGraph.findBox(box.address.uuid).nonEmpty())
            .forEach(box => uuidMap.add({source: box.address.uuid, target: box.address.uuid}))
        const result: Array<T> = []
        PointerField.decodeWith({
            map: (pointer, address) => {
                const remappedInternal = address.flatMap(addr =>
                    uuidMap.opt(addr.uuid).map(({target}) => addr.moveTo(target)))
                if (remappedInternal.nonEmpty()) {return remappedInternal}
                return options.mapPointer(pointer, address)
            }
        }, () => sourceBoxes.forEach(sourceBox => {
            const inputStream = new ByteArrayInput(sourceBox.toArrayBuffer())
            const targetUuid = uuidMap.get(sourceBox.address.uuid, "uuid mapping").target
            targetGraph.createBox(sourceBox.name as keyof BoxIO.TypeMap, targetUuid, box => {
                box.read(inputStream)
                options.modifyBox?.(box as T)
                result.push(box as T)
            })
        }))
        return result
    }
}
