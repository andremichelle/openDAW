import {ByteArrayInput, int, UUID} from "@opendaw/lib-std"

// The box records of a serialized graph (BoxGraph.toArrayBuffer), read without any schema: a record starts with its
// creation index, name and uuid, the fields follow. Lets a loader find the box types it needs before decoding.
export namespace GraphBytes {
    export type Entry = {
        readonly creationIndex: int
        readonly name: string
        readonly uuid: UUID.Bytes
        readonly fields: ByteArrayInput // positioned at the box's fields
    }

    export const entries = (arrayBuffer: ArrayBufferLike): Array<Entry> => {
        const input = new ByteArrayInput(arrayBuffer)
        const numBoxes = input.readInt()
        const entries: Array<Entry> = []
        for (let i = 0; i < numBoxes; i++) {
            const bytes = new Int8Array(input.readInt())
            input.readBytes(bytes)
            const fields = new ByteArrayInput(bytes.buffer)
            const creationIndex = fields.readInt()
            const name = fields.readString()
            const uuid = UUID.fromDataInput(fields)
            entries.push({creationIndex, name, uuid, fields})
        }
        return entries
    }

    export const names = (arrayBuffer: ArrayBufferLike): ReadonlySet<string> =>
        new Set(entries(arrayBuffer).map(({name}) => name))
}
